export function formatTime(seconds) {
  const value = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const parts = [Math.floor(value / 3600), Math.floor(value / 60) % 60, value % 60];
  return parts.map(part => String(part).padStart(2, '0')).join(':');
}

export function formatSize(bytes) {
  const size = Math.max(0, Number(bytes) || 0);
  if (size < 1024 * 1024) return `${size === 0 ? '0' : Math.max(1, Math.round(size / 1024))} KB`;
  if (size < 1024 ** 3) return `${(size / 1024 ** 2).toFixed(1)} MB`;
  return `${(size / 1024 ** 3).toFixed(1)} GB`;
}

export function errorText(error) {
  if (error?.name === 'NotAllowedError') return 'マイクへのアクセスが許可されていません。ブラウザの設定を確認してください。';
  if (error?.name === 'NotFoundError') return 'マイクが見つかりません。接続を確認してください。';
  if (error?.name === 'QuotaExceededError') return 'ブラウザの保存容量が不足しています。録音をダウンロードし、不要なデータを削除してください。';
  return error?.message || '予期しないエラーが発生しました。';
}

export function downloadBaseName(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `ezRec-${year}${month}${day}`;
}
