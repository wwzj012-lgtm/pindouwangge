/**
 * 资料页截图 fixture：在真实组件上挂载 AccountManagementModal。
 * AuthContext 与头像上传由 profile-modal-shots.mjs 的 esbuild 插件替换为
 * 离线 mock；错误/成功态通过 globalThis.__profileShotAvatarError 切换。
 */
import { createRoot } from 'react-dom/client';
import { AccountManagementModal } from '../src/components/AccountManagementModal';

export function mountProfileModalShots(): void {
  const container = document.getElementById('root');
  if (!container) throw new Error('#root not found');
  createRoot(container).render(<AccountManagementModal isOpen onClose={() => undefined} />);
}
