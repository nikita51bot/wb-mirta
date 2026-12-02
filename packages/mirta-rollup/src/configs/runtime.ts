import type { ExternalOption, Plugin, RenderChunkHook, RollupOptions } from 'rollup';

import { realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import multi from '@rollup/plugin-multi-entry';
import resolve from '@rollup/plugin-node-resolve';
import ts from '@rollup/plugin-typescript';
import replace from '@rollup/plugin-replace';
import terser from '@rollup/plugin-terser';
import { babel } from '@rollup/plugin-babel';
import { loadEnvReplacements, type EnvLoaderOptions } from '@mirta/env-loader';
import { readPackage } from '@mirta/package';
import { resolveMonorepoContextAsync } from '@mirta/workspace';

import del from '#plugins/del';
import wbRulesImports from '#plugins/wb-rules-imports';

import nodePath from 'node:path';

import {

  findPackageByChunkName,
  toVirtualModulePath

} from '#utils/monorepo';

import { getEntryPath } from '#utils/entry-path';

const mode = process.env.NODE_ENV ?? 'development';
const isProduction = mode === 'production';

const outDir = 'dist/es5';
const modulesDir = 'wb-rules-modules/';

const tsConfigFile = 'tsconfig.json';
const tsConfigBuildFile = 'tsconfig.build.json';

interface LinkedPackageDir {
  readonly name: string;
  readonly dir: string;
}

/**
 * Разрешает реальные пути установленных и `link:`-зависимостей из `package.json`,
 * сортируя от самых вложенных каталогов к родительским.
 *
 **/
function resolveLinkedPackageDirs(cwd: string): LinkedPackageDir[] {

  let dependencies: Record<string, string> | undefined;

  try {

    dependencies = readPackage(cwd).dependencies;

  }
  catch {

    return [];

  }

  if (!dependencies)
    return [];

  const req = createRequire(nodePath.join(cwd, 'package.json'));
  const entries: LinkedPackageDir[] = [];

  for (const name of Object.keys(dependencies)) {

    let dir: string;

    try {

      dir = nodePath.dirname(req.resolve(`${name}/package.json`));

    }
    catch {

      dir = nodePath.join(cwd, 'node_modules', name);

    }

    try {

      entries.push({
        name,
        dir: realpathSync(dir),
      });

    }
    catch {

      // Пакет отсутствует на диске — пропускаем.

    }

  }

  return entries.sort((left, right) => right.dir.length - left.dir.length);

}

/**
 * Строит путь вывода внутри `wb-rules-modules/packages/` для зависимости,
 * подключённой через `link:` (за пределами `node_modules`).
 *
 **/
function toLinkedModulePath(
  packageDirs: readonly LinkedPackageDir[],
  absoluteId: string
): string | undefined {

  const owner = packageDirs.find(
    entry => absoluteId === entry.dir || absoluteId.startsWith(entry.dir + nodePath.sep)
  );

  if (!owner)
    return undefined;

  const relativePath = nodePath
    .relative(owner.dir, absoluteId)
    .replaceAll(nodePath.sep, nodePath.posix.sep)
    .replace(/\.[^./]+$/, '')
    .replace(/^dist\//, '');

  return `${modulesDir}packages/${owner.name.replace(/^@/, '')}/${relativePath}.js`;

}

/**
 * Создаёт минификатор Terser для модулей в `wb-rules-modules/` под Duktape 2.7.0.
 *
 * `compress.sequences: false` обязателен из-за бага области видимости в Duktape
 * при связывании FunctionExpression через оператор запятая; `mangle.toplevel: true`
 * безопасно сжимает локальные символы внутри CommonJS-обёртки модулей.
 *
 **/
function createModulesMinifier(): Plugin {

  const baseTerser = terser({
    ecma: 5,
    compress: {
      ecma: 5,
      passes: 2,
      sequences: false,
    },
    mangle: {
      toplevel: true,
    },
    format: {
      ecma: 5,
      comments: false,
      // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-assignment
      quote_style: 1,
    },
  });

  return {
    ...baseTerser,
    name: 'terser-modules-only',
    renderChunk(code, chunk, outputOptions, meta) {

      if (!chunk.fileName.startsWith(modulesDir))
        return null;

      if (typeof baseTerser.renderChunk === 'function')
        return baseTerser.renderChunk.call(this, code, chunk, outputOptions, meta) as ReturnType<RenderChunkHook>;

      return null;

    },
  };

}

/**
 * Опции конфигурации сборки.
 *
 **/
export interface RuntimeConfigOptions {

  /** Корневая директория проекта. */
  cwd?: string;

  /**
   * Имя файла `tsconfig.json` для плагина TypeScript.
   *
   * Поведение по умолчанию:
   * - Если в целевом расположении существует `tsconfig.build.json` — будет использован он
   * - Иначе — `tsconfig.json`
   *
   **/
  tsconfig?: string;

  /** Внешние зависимости, исключённые из сборки. */
  external?: ExternalOption;

  /** Конфигурация загрузчика `.env`-файлов `dotenvx`, {@link EnvLoaderOptions}. */
  envLoader?: Omit<EnvLoaderOptions, 'mode' | 'cwd' | 'rootDir'>;

  /** Дополнительные плагины. */
  plugins?: Plugin[];

}

/**
 * Определяет файл tsconfig для сборки: сначала ищет `tsconfig.build.json`,
 * при его отсутствии возвращает `tsconfig.json`.
 *
 * @param cwd - Рабочая директория проекта
 * @returns Полный путь к найденному файлу конфигурации
 *
 * @since 0.4.6
 *
 **/
async function resolveTsConfigAsync(
  cwd: string,
  filePath: string,
  ignoreMissing?: boolean
): Promise<string | false | undefined> {

  const tsconfig = nodePath.resolve(cwd, filePath);

  try {

    await fs.access(tsconfig);
    return tsconfig;

  }
  catch {

    if (ignoreMissing)
      return false;

    if (nodePath.resolve(cwd) === process.cwd())
      return undefined;

    // Fallback на явный путь для изоляции
    return resolveTsConfigAsync(cwd, tsConfigFile, true);

  }

}

/**
 * Собирает Rollup-конфигурацию для сборки runtime-кода проекта с учётом монорепозитория и подстановки переменных окружения.
 *
 * @param options - Параметры: `cwd` — рабочая директория проекта; `external` — список внешних зависимостей; `envLoader` — опции загрузчика окружения; `plugins` — дополнительные Rollup-плагины
 * @returns Сконфигурированный объект RollupOptions, готовый для сборки в каталог `dist/es5`
 * @since 0.3.0
 */
export async function defineRuntimeConfig(
  options: RuntimeConfigOptions = {}
): Promise<RollupOptions> {

  const {
    cwd = process.cwd(),
    external,
    envLoader: envLoaderOptions,
    plugins = [],

  } = options;

  const monorepoContext = await resolveMonorepoContextAsync(cwd);
  const linkedPackageDirs = resolveLinkedPackageDirs(cwd);

  const tsconfig = options.tsconfig
    ? nodePath.resolve(cwd, options.tsconfig)
    : await resolveTsConfigAsync(cwd, tsConfigBuildFile);

  const defaultPlugins = [

    // Очистка директории dist перед сборкой
    del({
      targets: outDir,
    }),

    // Поддержка множественных входных файлов
    multi({
      exclude: ['src/wb-rules/*.disabled.[jt]s'],
      preserveModules: true,
    }),

    // Поиск зависимостей в node_modules
    resolve(),

    // Компиляция TypeScript
    ts({
      tsconfig,
      outDir,
      alwaysStrict: false,
      ignoreDeprecations: '6.0',
    }),

    // Транспиляция Babel
    babel({
      babelHelpers: 'bundled',
      extensions: ['.ts', '.js', '.mjs'],
      generatorOpts: {
        jsescOption: {
          minimal: true,
        },
      },
      assumptions: {
        iterableIsArray: true,
      },
      presets: [
        ['@babel/preset-env', {
          loose: true,
          exclude: [
            '@babel/transform-typeof-symbol',
          ],
        }],
      ],
      plugins: [
        ['@babel/plugin-transform-for-of', { assumeArray: true }],
        ['@babel/transform-spread', { loose: true }],
        'array-includes',
      ],
    }),

    // Обработка импортов для wb-rules
    wbRulesImports(),

    // Подстановка переменных окружения
    replace({
      preventAssignment: true,
      values: {

        // Загрузка переменных окружения
        ...loadEnvReplacements({
          ...envLoaderOptions,
          mode,
          cwd,
          rootDir: monorepoContext.rootDir,
        }),

        'process.env.NODE_ENV': JSON.stringify(mode),

        // Признак сборки в режиме разработки
        '__DEV__': JSON.stringify(!isProduction),
        // Автоматически меняется в процессе тестирования
        '__TEST__': 'false',

      },
      delimiters: ['\\b', '\\b(?![\'"]?[\\.\\:])'],
    }),

    // Минификация модулей только для production-сборки (`build`),
    // чтобы `:dev`-сборки оставались читаемыми.
    ...(isProduction ? [createModulesMinifier()] : []),

    // Очистка виртуальных файлов после сборки
    del({
      targets: `${outDir}/_virtual`,
      hook: 'closeBundle',
    }),
  ];

  return {

    input: 'src/wb-rules/*.[jt]s',

    external,

    plugins: [
      ...defaultPlugins,
      ...plugins,
    ],

    output: {

      format: 'cjs',
      strict: false,

      dir: outDir,
      preserveModules: true,

      entryFileNames(chunk) {

        // Относительный путь от корня репозитория.
        let chunkName = chunk.name;

        // Адаптация путей при сборке в монорепозитории.
        if (monorepoContext.packages.length !== 0) {

          const { rootDir } = monorepoContext;

          // Преобразуем chunkName (относительный путь от корня монорепозитория)
          // в абсолютный путь для корректного сравнения с cwd (абсолютным путём
          // к текущему пакету).
          //
          const absolutePath = nodePath.resolve(rootDir, chunkName);

          if (absolutePath.startsWith(cwd)) {

            // Путь в текущем проекте, не требует встраивания отдельным пакетом.
            chunkName = nodePath
              .relative(cwd, absolutePath)
              .replaceAll(nodePath.sep, nodePath.posix.sep);

          }
          else {

            // Ищем пакет монорепозитория, в котором находится указанный путь.
            const pkgDefinition = findPackageByChunkName(monorepoContext, chunkName);

            if (pkgDefinition)
              chunkName = toVirtualModulePath(chunkName, pkgDefinition);

          }

        }

        const resolvedEntry = getEntryPath(chunkName);

        // Если модуль подключён по `link:` (вне `node_modules`),
        // строим путь вывода по его пакету из `dependencies`.
        if (resolvedEntry === chunkName && linkedPackageDirs.length > 0) {

          const moduleId = chunk.facadeModuleId ?? chunk.moduleIds[0];

          if (moduleId && !moduleId.startsWith('\0')) {

            const linkedPath = toLinkedModulePath(linkedPackageDirs, nodePath.resolve(moduleId));

            if (linkedPath)
              return linkedPath;

          }

        }

        return resolvedEntry;

      },
    },
  };

}
