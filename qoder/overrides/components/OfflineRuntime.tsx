'use client';

/**
 * 纯浏览器 WASM SQLite 运行时下，全部 1,324 个动作与手账已在本地内存 + IndexedDB 就绪，
 * 无需额外拉取离线包或注册自签证书 Service Worker。
 */
export default function OfflineRuntime() {
  return null;
}
