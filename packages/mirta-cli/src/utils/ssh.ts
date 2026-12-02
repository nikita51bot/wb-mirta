import { SSH_AUTH_SOCK, SSH_CONTROL_PATH, SSH_DIR, SSH_MUX_ARGS } from '#auth/constants';
import { KNOWN_SSH_PORT } from '#config/constants';
import type { MirtaConnection } from '#config/types';
import { runCommandAsync, STDIO_CAPTURE_ERRORS, STDIO_INTERACTIVE } from './shell';

/**
 * Гарантирует существование каталога `SSH_DIR` (`~/.ssh`) для сокетов агента и ControlMaster.
 *
 * @param connection - Конфигурация подключения к контроллеру.
 *
 **/
export async function ensureSshDirAsync(connection: MirtaConnection): Promise<void> {

  await runCommandAsync.inUnixShell(connection.wsl)('mkdir', ['-p', SSH_DIR], {
    stdio: STDIO_CAPTURE_ERRORS,
  });

}

/**
 * Закрывает мультиплексированное SSH-соединение, если оно открыто.
 *
 * @param connection - Конфигурация подключения к контроллеру.
 *
 **/
export async function closeSshMuxAsync(connection: MirtaConnection): Promise<void> {

  try {

    const closeArgs = ['-O', 'exit', '-o', `ControlPath=${SSH_CONTROL_PATH}`];

    if (connection.port && connection.port !== KNOWN_SSH_PORT)
      closeArgs.push('-p', String(connection.port));

    closeArgs.push(`${connection.username}@${connection.hostname}`);

    await runCommandAsync.inUnixShell(connection.wsl)('ssh', closeArgs, {
      env: {
        SSH_AUTH_SOCK,
      },
      stdio: STDIO_CAPTURE_ERRORS,
    });

  }
  catch {

    // Мастер-соединение уже закрыто или не создавалось.

  }

}

/**
 * Проверяет, существует ли указанная группа на удалённом контроллере Wiren Board.
 *
 * Использует команду `getent group <group>` через SSH для проверки наличия группы.
 * Поддерживает выполнение через WSL2 на Windows.
 *
 * @param group - Имя группы (например, 'wb-users').
 * @param connection - Конфигурация подключения к контроллеру.
 * @returns `true`, если группа найдена, иначе `false`.
 *
 * @since 0.4.0
 *
 **/
export async function hasRemoteGroupAsync(
  group: string,
  connection: MirtaConnection,
  isPasswordAuth: boolean
): Promise<boolean> {

  const { hostname, username, port } = connection;

  const args: string[] = [...SSH_MUX_ARGS];

  if (port)
    args.push('-p', String(port));

  args.push(`${username}@${hostname}`, `getent group ${group} > /dev/null 2>&1`);

  const result = await runCommandAsync.inUnixShell(connection.wsl)('ssh', args, {
    env: {
      SSH_AUTH_SOCK,
    },
    stdio: isPasswordAuth
      ? STDIO_INTERACTIVE
      : STDIO_CAPTURE_ERRORS,
    doneCodes: [0, 2],
    cancelCodes: [130],
  });

  return result.code === 0;

}
