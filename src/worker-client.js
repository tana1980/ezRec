export function createWorkerClient(worker, onMessage = () => {}) {
  let pending = null;
  let failure = null;

  function fail(error) {
    failure = error;
    if (pending) {
      pending.reject(error);
      pending = null;
    }
  }

  worker.onmessage = ({ data }) => {
    if (data.type === 'error') {
      fail(new Error(data.message));
      return;
    }
    onMessage(data);
    if (pending?.type === data.type) {
      const { resolve } = pending;
      pending = null;
      resolve(data);
    }
  };
  worker.onerror = event => {
    event.preventDefault?.();
    fail(new Error(event.message || '音声処理ワーカーが停止しました。'));
  };

  return {
    wait(type) {
      if (failure) return Promise.reject(failure);
      if (pending) return Promise.reject(new Error('音声処理が重複しました。'));
      return new Promise((resolve, reject) => {
        pending = { type, resolve, reject };
      });
    },
    get failure() {
      return failure;
    },
  };
}
