// Keep one active write and one pending revision. Capture the latest document
// only when the writer is free, so queued edits never retain old canvases.
export function createAutosave(
  writeLatest: () => Promise<void>,
  report: (error: string | null) => void,
  delay = 150,
  maxWait = 1500,
  saving?: (active: boolean) => void,
) {
  let pending = false;
  let failed = false;
  let ready = false;
  let writing: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  function flush(): Promise<void> {
    clearTimeout(timer);
    clearTimeout(deadline);
    timer = deadline = undefined;
    ready = pending;
    if (writing) return writing;
    if (!pending) return Promise.resolve();
    writing = Promise.resolve().then(async () => {
      while (ready && pending) {
        ready = pending = false;
        try {
          await writeLatest();
          failed = false;
          report(null);
        } catch (error) {
          failed = true;
          report(error instanceof Error && error.message.startsWith("画布连线无效")
            ? error.message : "保存失败，请检查浏览器权限或存储空间，关闭前请导出稿件");
        }
      }
      writing = undefined;
      saving?.(pending);
    });
    return writing;
  }

  function changed(immediate = false) {
    pending = true;
    saving?.(true);
    if (immediate || ready) return void flush();
    clearTimeout(timer);
    timer = setTimeout(flush, delay);
    deadline ??= setTimeout(flush, maxWait);
  }

  return {
    changed, flush,
    retry() {
      if (failed && !writing) { pending = true; saving?.(true); }
      return flush();
    },
    isDirty: () => pending || !!writing || failed,
  };
}

export function watchPageLifecycle(save: ReturnType<typeof createAutosave>, checkpoint?: () => boolean) {
  const flush = () => void save.flush();
  const onVisibility = () => {
    if (document.visibilityState === "hidden") flush();
  };
  const onExit = (event: BeforeUnloadEvent) => {
    if (!save.isDirty()) return;
    const protectedRevision = checkpoint?.();
    flush();
    if (protectedRevision) return;
    event.preventDefault();
    event.returnValue = true;
  };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", flush);
  window.addEventListener("beforeunload", onExit);
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", flush);
    window.removeEventListener("beforeunload", onExit);
  };
}
