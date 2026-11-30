export function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

export async function message(command) {
  let response;
  try {
    response = await chrome.runtime.sendMessage(command);
  } catch {
    throw new Error('摘页暂时无法连接，请关闭后重试。');
  }
  if (!response?.ok) throw new Error(response?.error || '无法完成操作，请稍后重试。');
  return response;
}

export function sourceUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function sourceHost(value) {
  return sourceUrl(value)?.host || '网页';
}

export function syncChanges(callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.hasOwn(changes, 'page-clippings.state')) void callback();
  });
}
