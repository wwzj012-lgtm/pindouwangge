import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  User,
  Camera,
  LogOut,
  ShieldCheck,
  Upload,
  AlertCircle,
  Loader2,
  KeyRound,
  Lock,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { resolvePhotoUrl, uploadAvatar } from '../utils/avatar';

interface AccountManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenVipModal?: () => void;
}

/** 访客 / 第三方登录账号没有应用内密码，不能自助改密。 */
function canChangePassword(authProvider: string | undefined): boolean {
  return authProvider === undefined || authProvider === 'password';
}

export const AccountManagementModal: React.FC<AccountManagementModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { userProfile, updateUserProfile, changePassword, logoutUser, isVip, isPro } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Profile Form State
  const [displayName, setDisplayName] = useState(userProfile?.displayName || '');
  const [photoURL, setPhotoURL] = useState(userProfile?.photoURL || '');
  const [isProcessingAvatar, setIsProcessingAvatar] = useState(false);
  const isProcessingAvatarRef = useRef(false);

  // Password Form State
  const [showPasswordSection, setShowPasswordSection] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmittingPassword, setIsSubmittingPassword] = useState(false);

  // Loading & Notice State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [msg, setMsg] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => { if (isOpen) setMsg(null); }, [isOpen]);

  // Sync form state when userProfile updates or modal opens
  useEffect(() => {
    if (isOpen && userProfile) {
      setDisplayName(userProfile.displayName || '');
      setPhotoURL(userProfile.photoURL || '');
    }
  }, [isOpen, userProfile]);

  if (!isOpen) return null;

  const passwordEnabled = canChangePassword(userProfile?.authProvider);

  // Handle Avatar Upload: compress + binary upload, then commit via 保存修改.
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = e.target.files?.[0];
    if (!file || isProcessingAvatarRef.current || isSubmitting) {
      input.value = '';
      return;
    }

    isProcessingAvatarRef.current = true;
    setIsProcessingAvatar(true);
    setMsg({ text: '正在压缩并上传头像…', isError: false });
    try {
      const avatar = await uploadAvatar(file);
      setPhotoURL(avatar.url);
      setMsg({ text: '头像已上传，点击下方的“保存个人资料修改”完成更换', isError: false });
    } catch (error) {
      setMsg({ text: error instanceof Error ? error.message : '头像上传失败，请稍后重试', isError: true });
    } finally {
      isProcessingAvatarRef.current = false;
      setIsProcessingAvatar(false);
      input.value = '';
    }
  };

  // Submit Profile Updates
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);

    if (isSubmitting || isProcessingAvatar) return;

    const nextDisplayName = displayName.trim();
    if (nextDisplayName.length < 1 || nextDisplayName.length > 80) {
      setMsg({ text: '用户昵称长度需为 1 至 80 个字符', isError: true });
      return;
    }

    const changes: { displayName?: string; photoURL?: string } = {};
    if (nextDisplayName !== (userProfile?.displayName ?? '').trim()) {
      changes.displayName = nextDisplayName;
    }
    if (photoURL !== (userProfile?.photoURL ?? '')) {
      changes.photoURL = photoURL;
    }

    if (Object.keys(changes).length === 0) {
      setMsg({ text: '没有需要保存的资料修改', isError: false });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await updateUserProfile(changes);
      setMsg({ text: res.message, isError: !res.success });
      if (res.success) {
        setDisplayName(nextDisplayName);
      }
    } catch {
      setMsg({ text: '资料保存失败，请检查网络后重试', isError: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Submit Password Change (independent of profile save)
  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);

    if (isSubmittingPassword) return;
    if (!passwordEnabled) {
      setMsg({ text: '当前账号未使用密码登录，无法在此修改密码', isError: true });
      return;
    }

    if (!currentPassword) {
      setMsg({ text: '请输入当前密码', isError: true });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 72) {
      setMsg({ text: '新密码长度需为 8 至 72 个字符', isError: true });
      return;
    }
    if (newPassword !== confirmPassword) {
      setMsg({ text: '两次输入的新密码不一致', isError: true });
      return;
    }
    if (newPassword === currentPassword) {
      setMsg({ text: '新密码不能与当前密码相同', isError: true });
      return;
    }

    setIsSubmittingPassword(true);
    try {
      const res = await changePassword(currentPassword, newPassword);
      setMsg({ text: res.message, isError: !res.success });
      if (res.success) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setShowPasswordSection(false);
      }
    } catch {
      setMsg({ text: '密码修改失败，请检查网络后重试', isError: true });
    } finally {
      setIsSubmittingPassword(false);
    }
  };

  // Logout Handler
  const handleLogout = async () => {
    if (window.confirm('确定要退出当前账号吗？')) {
      try {
        await logoutUser();
        onClose();
      } catch {
        setMsg({ text: '退出失败，请稍后重试', isError: true });
      }
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="账号管理" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto">
      <div className="relative w-full max-w-lg bg-[#FAF9FD] border border-purple-200/80 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] text-slate-800 animate-in fade-in zoom-in-95 duration-200">

        {/* Modal Header */}
        <div className="px-6 py-4 bg-purple-50/70 border-b border-purple-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-purple-100 text-purple-600 border border-purple-200 flex items-center justify-center font-bold shrink-0">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-800 flex items-center gap-2">
                账号管理
                <span className="text-[10px] bg-purple-50 text-purple-700 border border-purple-200 px-2 py-0.5 rounded-full font-bold">
                  {isPro ? '商家Pro' : isVip ? 'VIP会员' : '标准用户'}
                </span>
              </h3>
              <p className="text-xs text-slate-500">修改头像、昵称与登录密码</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭账号管理"
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-purple-100 rounded-xl transition-colors cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Scroll Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 custom-scrollbar">

          {/* Status Toast Message */}
          {msg && (
            <div
              role={msg.isError ? 'alert' : 'status'}
              className={`p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2 border ${
                msg.isError
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{msg.text}</span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-5">

            {/* Section 1: 修改头像 (Modify Avatar) */}
            <div className="space-y-3 bg-white p-4 rounded-2xl border border-purple-100">
              <label className="text-xs font-extrabold text-purple-700 flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-purple-600" />
                <span>修改个人头像</span>
              </label>

              <div className="flex items-center gap-4">
                {/* Current Avatar Preview */}
                <div className="relative shrink-0">
                  <div className="w-16 h-16 rounded-2xl ring-2 ring-purple-500/50 p-0.5 bg-gradient-to-tr from-purple-600 to-indigo-600 overflow-hidden shadow-lg">
                    {photoURL ? (
                      <img src={resolvePhotoUrl(photoURL) ?? photoURL} alt="Avatar" className="w-full h-full object-cover rounded-[14px]" />
                    ) : (
                      <div className="w-full h-full rounded-[14px] bg-purple-900 text-white font-black text-xl flex items-center justify-center">
                        {displayName?.[0] || '豆'}
                      </div>
                    )}
                  </div>
                </div>

                {/* Upload Control */}
                <div className="flex-1 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isProcessingAvatar || isSubmitting}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-purple-600 text-white text-xs font-extrabold shadow-md hover:bg-purple-500 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                  >
                    {isProcessingAvatar ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{isProcessingAvatar ? '正在上传…' : '上传本地图片'}</span>
                  </button>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    支持 JPG / PNG / WebP，原图最大 20MB，系统会自动压缩后上传
                  </p>
                </div>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                  className="hidden"
                />
              </div>
            </div>

            {/* Section 2: 昵称与账号信息 (Nickname + Read-only Account Info) */}
            <div className="space-y-3 bg-white p-4 rounded-2xl border border-purple-100">
              <label htmlFor="account-display-name" className="text-xs font-extrabold text-purple-700 flex items-center gap-1.5">
                <User className="w-4 h-4 text-purple-600" />
                <span>修改账号昵称</span>
              </label>
              <input
                type="text"
                id="account-display-name"
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                placeholder="请输入创作者昵称 (如: 拼豆达人_小星)"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 text-sm font-bold placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-purple-500 transition-all"
                maxLength={80}
              />

              {/* Read-only Account Info */}
              <div className="space-y-2 rounded-xl bg-slate-50 border border-slate-100 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400 font-bold flex items-center gap-1.5">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>账号邮箱</span>
                  </span>
                  <span className="text-slate-700 font-bold truncate max-w-[60%]" title={userProfile?.email ?? undefined}>
                    {userProfile?.email || '未绑定邮箱'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400 font-bold flex items-center gap-1.5">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>拼豆号</span>
                  </span>
                  <span className="text-slate-700 font-bold">{userProfile?.uid ? userProfile.uid.slice(0, 9) : '—'}</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  账号信息不可更改，如需变更请联系客服处理
                </p>
              </div>
            </div>

            {/* Save Profile Button */}
            <button
              type="submit"
              disabled={isSubmitting || isProcessingAvatar}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-black text-sm shadow-lg shadow-purple-600/30 flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-98 disabled:opacity-50"
            >
              {isSubmitting || isProcessingAvatar ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isProcessingAvatar ? '正在上传头像...' : '正在保存设置...'}</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>保存个人资料修改</span>
                </>
              )}
            </button>
          </form>

          {/* Section 3: 修改密码 (Change Password, collapsible) */}
          <div className="bg-white p-4 rounded-2xl border border-purple-100 space-y-3">
            <button
              type="button"
              onClick={() => setShowPasswordSection((previous) => !previous)}
              aria-expanded={showPasswordSection}
              className="w-full flex items-center justify-between cursor-pointer text-left"
            >
              <span className="text-xs font-extrabold text-purple-700 flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-purple-600" />
                <span>修改登录密码</span>
              </span>
              {showPasswordSection ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {showPasswordSection && (
              passwordEnabled ? (
                <form onSubmit={handlePasswordSubmit} className="space-y-3">
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="当前密码"
                    autoComplete="current-password"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 text-sm font-bold placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-purple-500 transition-all"
                  />
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="新密码（至少 8 位）"
                    autoComplete="new-password"
                    maxLength={72}
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 text-sm font-bold placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-purple-500 transition-all"
                  />
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="确认新密码"
                    autoComplete="new-password"
                    maxLength={72}
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 text-sm font-bold placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-purple-500 transition-all"
                  />
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    密码长度为 8-72 位；修改成功后其他设备将自动退出登录
                  </p>
                  <button
                    type="submit"
                    disabled={isSubmittingPassword}
                    className="w-full py-2.5 rounded-2xl bg-purple-100 hover:bg-purple-200 text-purple-700 border border-purple-200 font-extrabold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-98 disabled:opacity-50"
                  >
                    {isSubmittingPassword ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>正在修改密码...</span>
                      </>
                    ) : (
                      <>
                        <KeyRound className="w-4 h-4" />
                        <span>保存新密码</span>
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  当前账号通过{userProfile?.authProvider === 'guest' ? '访客方式' : '第三方方式'}登录，未设置应用内密码，无法在此修改密码
                </p>
              )
            )}
          </div>

          {/* Divider */}
          <div className="border-t border-purple-100 pt-2" />

          {/* BOTTOM LOGOUT BUTTON (最下方有个退出账号按钮) */}
          <div className="pt-1">
            <button
              type="button"
              onClick={handleLogout}
              className="w-full py-3 px-4 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-extrabold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md hover:shadow-sm active:scale-98"
            >
              <LogOut className="w-4 h-4 text-rose-600" />
              <span>退出账号</span>
            </button>
          </div>

        </div>
      </div>
    </div>
  );
};
