import { createWriteStream } from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdir, open, rename, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Writable } from 'node:stream';
import winston from 'winston';

const LOG_SOURCE_FILE = 'log_manager.ts';
const requestLogContext = new AsyncLocalStorage<string | undefined>();
type LogLevel = 'error' | 'warn' | 'info' | 'debug';
type LogMetadata = Record<string, unknown>;

interface LogManagerOptions {
  directory: string;
  fileName: string;
  maxFileSizeBytes: number;
}

class RotatingLogStream extends Writable {
  private readonly filePath: string;
  private readonly directory: string;
  private readonly maxFileSizeBytes: number;
  private currentSize: number;

  public constructor(directory: string, fileName: string, maxFileSizeBytes: number, currentSize: number) {
    super();
    this.directory = directory;
    this.filePath = join(directory, fileName);
    this.maxFileSizeBytes = maxFileSizeBytes;
    this.currentSize = currentSize;
  }

  public static async prepare(options: LogManagerOptions): Promise<RotatingLogStream> {
    await mkdir(options.directory, { recursive: true });
    const filePath = join(options.directory, options.fileName);
    try {
      const fileStats = await stat(filePath);
      if (fileStats.isFile()) {
        await RotatingLogStream.renameWithTimestamp(options.directory, filePath, options.fileName);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const file = await open(filePath, 'a');
    try {
      const fileStats = await file.stat();
      if (!fileStats.isFile()) throw new Error('日志文件路径必须指向普通文件');
      return new RotatingLogStream(options.directory, options.fileName, options.maxFileSizeBytes, fileStats.size);
    } finally {
      await file.close();
    }
  }

  private static async renameWithTimestamp(directory: string, filePath: string, fileName: string): Promise<void> {
    const extensionIndex = fileName.lastIndexOf('.');
    const stem = extensionIndex > 0 ? fileName.slice(0, extensionIndex) : fileName;
    const extension = extensionIndex > 0 ? fileName.slice(extensionIndex) : '';
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    let index = 0;
    let backupPath: string;
    do {
      const suffix = index === 0 ? '' : `-${index}`;
      backupPath = join(directory, `${stem}-${timestamp}${suffix}${extension}`);
      index += 1;
      try {
        await stat(backupPath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          await rename(filePath, backupPath);
          return;
        }
        throw error;
      }
    } while (true);
  }

  private async rotate(): Promise<void> {
    await RotatingLogStream.renameWithTimestamp(this.directory, this.filePath, basename(this.filePath));
    this.currentSize = 0;
  }

  public override _write(chunk: Buffer | string, encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
    const write = async (): Promise<void> => {
      if (this.currentSize > 0 && this.currentSize + data.length >= this.maxFileSizeBytes) await this.rotate();
      await new Promise<void>((resolve, reject) => {
        const fileStream = createWriteStream(this.filePath, { flags: 'a' });
        fileStream.once('error', reject);
        fileStream.end(data, resolve);
      });
      this.currentSize += data.length;
    };
    write().then(() => callback(), (error: Error) => callback(error));
  }
}

/** 统一管理控制台和文件日志，并在启动及达到文件大小上限时归档日志*/
class LogManager {
  private readonly logger: winston.Logger;

  /** 创建可在文件日志初始化前使用的控制台日志。 */
  public constructor() {
    this.logger = winston.createLogger({
      levels: winston.config.npm.levels,
      level: 'info',
      format: winston.format.combine(
        winston.format.errors({ stack: true }),
        winston.format.timestamp(),
        winston.format.printf((info) => {
          const { timestamp, source, level, message, ...metadata } = info;
          const details = Object.keys(metadata).length === 0 ? '' : ` ${JSON.stringify(metadata)}`;
          return `${timestamp} [${source}] ${level}: ${message}${details}`;
        }),
      ),
      transports: [new winston.transports.Console({ stderrLevels: ['error'] })],
    });
  }

  /** 准备日志目录、归档上次运行的日志并挂载文件输出。 */
  public async initialize(options: LogManagerOptions): Promise<void> {
    if (!Number.isInteger(options.maxFileSizeBytes) || options.maxFileSizeBytes <= 0) {
      throw new Error('maxFileSizeBytes must be a positive integer');
    }
    const stream = await RotatingLogStream.prepare(options);
    const transport = new winston.transports.Stream({ stream });
    const { directory, fileName } = options;
    stream.once('error', (error) => {
      this.logger.remove(transport);
      this.error(LOG_SOURCE_FILE, '写入日志文件失败', { directory, fileName, error });
    });
    this.logger.add(transport);
    this.info(LOG_SOURCE_FILE, '日志管理器已初始化', { directory, fileName });
  }

  public error(source: string, message: string, metadata?: LogMetadata): void { this.write('error', source, message, metadata); }
  public warn(source: string, message: string, metadata?: LogMetadata): void { this.write('warn', source, message, metadata); }
  public info(source: string, message: string, metadata?: LogMetadata): void { this.write('info', source, message, metadata); }
  public debug(source: string, message: string, metadata?: LogMetadata): void { this.write('debug', source, message, metadata); }

  public close(): void { this.logger.close(); }

  private write(level: LogLevel, source: string, message: string, metadata?: LogMetadata): void {
    const safeMetadata = Object.fromEntries(Object.entries(metadata ?? {}).map(([key, value]) => [
      key,
      value instanceof Error
        ? { name: value.name, message: value.message, code: (value as NodeJS.ErrnoException).code, stack: value.stack }
        : value,
    ]));
    const requestId = requestLogContext.getStore();
    if (requestId !== undefined) safeMetadata.requestId ??= requestId;
    this.logger.log(level, message, { ...safeMetadata, source });
  }
}

const logManager = new LogManager();
let initializationStarted = false;

/** 使用给定配置初始化文件日志。失败后仍可通过同一管理器输出到控制台。 */
async function initializeLogManager(options: LogManagerOptions): Promise<void> {
  if (initializationStarted) throw new Error('LogManager initialization has already started');
  initializationStarted = true;
  try {
    await logManager.initialize(options);
  } catch (error) {
    initializationStarted = false;
    throw error;
  }
}

/** 获取唯一日志管理器，启动过程中也可写入控制台日志。 */
function getLogManager(): LogManager {
  return logManager;
}

/** 为请求处理及其异步操作产生的日志附加同一个请求编号。 */
function runWithLogRequestId<T>(requestId: string, handleRequest: () => T): T {
  return requestLogContext.run(requestId, handleRequest);
}

/** 保留当前请求编号，供由其他请求或事件触发的延迟操作使用。 */
function bindLogRequestId<Args extends unknown[], Result>(callback: (...args: Args) => Result): (...args: Args) => Result {
  const requestId = requestLogContext.getStore();
  return (...args) => requestLogContext.run(requestId, callback, ...args);
}

export { initializeLogManager, getLogManager, runWithLogRequestId, bindLogRequestId };
