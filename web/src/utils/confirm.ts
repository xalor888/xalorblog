import { ref } from 'vue';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export const confirmState = ref<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive: boolean;
}>({
  open: false,
  title: '确认操作',
  message: '',
  confirmLabel: '确认',
  cancelLabel: '取消',
  destructive: false,
});

let resolver: ((ok: boolean) => void) | null = null;

export function askConfirm(opts: string | ConfirmOptions): Promise<boolean> {
  const o: ConfirmOptions = typeof opts === 'string' ? { message: opts } : opts;
  if (resolver) {
    resolver(false);
    resolver = null;
  }
  confirmState.value = {
    open: true,
    title: o.title || '确认操作',
    message: o.message,
    confirmLabel: o.confirmLabel || (o.destructive ? '确认删除' : '确认'),
    cancelLabel: o.cancelLabel || '取消',
    destructive: Boolean(o.destructive),
  };
  return new Promise<boolean>((resolve) => {
    resolver = resolve;
  });
}

export function settleConfirm(result: boolean): void {
  confirmState.value.open = false;
  const r = resolver;
  resolver = null;
  r?.(result);
}
