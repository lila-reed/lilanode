import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 共享的持久数据目录。独立部署和离线测试可另行指定，源码与静态资源不从此目录加载。 */
export const DATA_ROOT = resolve(process.env.AI_DATA_ROOT || fileURLToPath(new URL('../../../../../.bin/', import.meta.url)));
