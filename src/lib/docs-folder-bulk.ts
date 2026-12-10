/**
 * 侧栏文件夹的「全部展开 / 全部收起」信号。
 *
 * 只活在浏览器内存里，不落盘：
 * - 已挂载的折叠夹通过订阅立刻响应；
 * - 之后才挂载的折叠夹（比如展开父级后才渲染出来的子级、切换项目后的新树）
 *   读 `currentBulkState()` 跟随最后一次批量操作，这样「全部展开」才能一直级联下去。
 */

type Listener = (open: boolean) => void;

const listeners = new Set<Listener>();
let bulkState: boolean | null = null;

export function subscribeBulkFolders(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitBulkFolders(open: boolean) {
  bulkState = open;
  for (const listener of listeners) listener(open);
}

/** 最后一次批量操作的结果；没做过批量操作时返回 null，折叠夹按各自记忆的状态渲染。 */
export function currentBulkState() {
  return bulkState;
}
