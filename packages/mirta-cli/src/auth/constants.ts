import { expandHomeDir } from '#utils/file-system';

/**
 * Базовая директория для SSH-файлов в зависимости от платформы.
 *
 * На Unix-системах — домашняя директория пользователя.
 * На Windows — используется символ `~`, который раскрывается в оболочке.
 *
 * Используется для формирования пути к сокету SSH-агента.
 *
 * @since 0.4.0
 *
 **/
export const SSH_DIR = expandHomeDir('~/.ssh');

/**
 * Путь к сокету изолированного ssh-agent.
 *
 * @since 0.4.0
 *
 **/
export const SSH_AUTH_SOCK = SSH_DIR + '/mirta-agent.sock';

/**
 * Путь к управляющему сокету мультиплексированного соединения.
 *
 * Позволяет всем вызовам `ssh` и `rsync` в рамках одного деплоя
 * использовать одно TCP-соединение и один ввод пароля.
 *
 * @since 0.5.4
 *
 **/
export const SSH_CONTROL_PATH = SSH_DIR + '/mirta-mux-%C';

/**
 * Опции `ssh` для мультиплексирования соединения.
 *
 * @since 0.5.4
 *
 **/
export const SSH_MUX_ARGS = [
  '-o',
  'ControlMaster=auto',
  '-o',
  `ControlPath=${SSH_CONTROL_PATH}`,
  '-o',
  'ControlPersist=60',
] as const;

/**
 * Время жизни ключа, используемое в ssh-agent по умолчанию.
 *
 * @since 0.4.0
 *
 **/
export const DEFAULT_SSH_KEY_TTL = '15m';
