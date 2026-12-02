import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Database,
  Grid,
  HardDrive,
  Image,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Trash2,
  Check,
  Compass,
  EyeOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  deleteCloudExportedPatternAndLocal,
  deleteLocalExportedPatternCopy,
  getExportedPatternPreview,
  getPatternProject,
  getTrashedPatterns,
  getUserExportedPatterns,
  normalizePatternTitle,
  patternDeletionActions,
  purgeTrashedPattern,
  requiresExplicitCloudBinding,
  restoreTrashedPattern,
  retryPatternCloudSync,
  renameExportedPattern,
  type ExportedPatternRecord,
  type TrashedPatternSummary,
} from '../utils/patternHistory';
import {
  setCommunityPostVisibility,
  withdrawCommunityPost,
  type CommunityPostVisibility,
} from '../utils/communityApi';
import { PatternConfirmDialog } from './PatternConfirmDialog';
import { PatternPublicationDialog } from './PatternPublicationDialog';
import { formatChinaDate } from '../utils/dateUtils';
import type { ContinueEditingPattern } from '../utils/savedPatternNavigation';
import { editCommunityPattern, isPatternPublicationUnlocked, publishCommunityPattern } from '../utils/communityPatternPublication';
import { PatternPublishDialog, type PatternEditingPost } from './PatternPublishDialog';
import type { CommunityPublicationMetadata } from '../utils/communityPatternPublication';

interface UserPatternsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onContinueEditing: ContinueEditingPattern;
  onOpenCommunity: () => void;
  onOpenAuthModal: () => void;
  /** Optional record selected from the profile gallery for immediate publishing. */
  initialPublishRecord?: ExportedPatternRecord | null;
}

const COMMUNITY_TAG_OPTIONS = ['像素拼豆', '人物', '动物', '风景', '动漫', '原创', '节日', '字母 Logo'];
const COMMUNITY_MAX_TAGS = 5;
const COMMUNITY_MAX_TAG_LENGTH = 24;

function isCommunityPublished(record: ExportedPatternRecord): boolean {
  return Boolean(record.communityPost) || record.status === 1;
}

function communityStatusLabel(record: ExportedPatternRecord, isEn: boolean): string {
  if (record.communityPost?.visibility === 'private') return isEn ? 'Private' : '私密';
  if (record.communityPost?.visibility === 'public') return isEn ? 'Public' : '公开';
  return isCommunityPublished(record) ? (isEn ? 'Published' : '已发布') : (isEn ? 'Unpublished' : '未发布');
}

function PatternCover({ record, userId }: { record: ExportedPatternRecord; userId: string | null }): React.ReactElement {
  const [url, setUrl] = useState<string | null>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const [isNearViewport, setIsNearViewport] = useState(Boolean(record.previewBlob));
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewAttempt, setPreviewAttempt] = useState(0);

  useEffect(() => {
    if (isNearViewport || record.previewBlob || !record.hasPreview || !record.cloudRevision) return;
    const target = coverRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setIsNearViewport(true);
      observer.disconnect();
    }, { rootMargin: '300px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [isNearViewport, record.cloudRevision, record.hasPreview, record.previewBlob]);

  useEffect(() => {
    if (!isNearViewport && !record.previewBlob) return;
    let active = true;
    let objectUrl: string | null = null;
    setUrl(null);
    setPreviewFailed(false);
    void Promise.resolve().then(() => record.previewBlob
      ?? (record.hasPreview && record.cloudRevision
        ? getExportedPatternPreview(record.id, record.cloudRevision, userId)
        : null)).then((preview) => {
      if (!active) return;
      if (!preview) {
        setPreviewFailed(Boolean(record.hasPreview));
        return;
      }
      objectUrl = URL.createObjectURL(preview);
      setUrl(objectUrl);
    }).catch(() => {
      if (active) setPreviewFailed(true);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [isNearViewport, previewAttempt, record.id, record.previewBlob, record.hasPreview, record.cloudRevision, userId]);

  return (
    <div ref={coverRef} className="relative aspect-[4/3] w-full shrink-0 overflow-hidden bg-slate-950">
      {url ? (
        <img src={url} alt="" loading="lazy" decoding="async" fetchPriority="low" className="h-full w-full object-contain [image-rendering:pixelated]" />
      ) : previewFailed ? (
        <button type="button" onClick={() => setPreviewAttempt(attempt => attempt + 1)} className="flex h-full min-h-11 w-full items-center justify-center gap-2 text-sm text-slate-300 hover:text-white">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />预览加载失败，点击重试
        </button>
      ) : (
        <div className="flex h-full w-full items-center justify-center text-slate-600">
          <Image className="h-7 w-7" />
        </div>
      )}
    </div>
  );
}

function statusLabel(status: ExportedPatternRecord['syncState'], isEn: boolean): string {
  if (status === 'synced') return isEn ? 'Cloud synced' : '已同步云端';
  if (status === 'pending') return isEn ? 'Waiting to sync' : '等待同步';
  if (status === 'failed') return isEn ? 'Sync failed' : '同步失败';
  return isEn ? 'This device only' : '仅本机保存';
}

function statusClass(status: ExportedPatternRecord['syncState']): string {
  if (status === 'synced') return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300';
  if (status === 'failed') return 'border-rose-500/40 bg-rose-500/10 text-rose-300';
  if (status === 'pending') return 'border-amber-500/40 bg-amber-500/10 text-amber-300';
  return 'border-slate-600 bg-slate-800 text-slate-300';
}

function isCompletionUnlocked(record: ExportedPatternRecord): boolean {
  return isPatternPublicationUnlocked(record);
}

export const UserPatternsModal: React.FC<UserPatternsModalProps> = ({
  isOpen,
  onClose,
  onContinueEditing,
  onOpenCommunity,
  onOpenAuthModal,
  initialPublishRecord = null,
}) => {
  const { currentUser } = useAuth();
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const sessionEpochRef = useRef(0);
  const { language } = useLanguage();
  const isEn = language === 'en';
  const [records, setRecords] = useState<ExportedPatternRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const editRequestRef = useRef(0);
  const publishRequestRef = useRef<symbol | null>(null);
  const continueEditingRef = useRef(onContinueEditing);
  continueEditingRef.current = onContinueEditing;
  // Invalidate during the close/unmount commit, before a pending read resumes.
  useLayoutEffect(() => {
    sessionEpochRef.current += 1;
    editRequestRef.current += 1;
    publishRequestRef.current = null;
    setBusyId(null);
    return () => { sessionEpochRef.current += 1; editRequestRef.current += 1; };
  }, [isOpen, currentUser?.uid]);
  const [message, setMessage] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [section, setSection] = useState<'library' | 'published' | 'trash'>('library');
  const [publishTarget, setPublishTarget] = useState<ExportedPatternRecord | null>(null);
  const [publishTitle, setPublishTitle] = useState('');
  const [publishDescription, setPublishDescription] = useState('');
  const [publishVisibility, setPublishVisibility] = useState<CommunityPostVisibility>('public');
  const [publishTags, setPublishTags] = useState<string[]>([]);
  const [publishTagDraft, setPublishTagDraft] = useState('');
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publicationTarget, setPublicationTarget] = useState<ExportedPatternRecord | null>(null);
  const [editingPost, setEditingPost] = useState<PatternEditingPost | null>(null);
  const [editingBusy, setEditingBusy] = useState(false);
  const [editingError, setEditingError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ record: ExportedPatternRecord; scope: 'local' | 'cloud' } | null>(null);
  const [deleteDialogError, setDeleteDialogError] = useState<string | null>(null);
  const [publicationDialogError, setPublicationDialogError] = useState<string | null>(null);
  const [trashRecords, setTrashRecords] = useState<TrashedPatternSummary[]>([]);
  const [trashLoading, setTrashLoading] = useState(false);
  const [trashBusyId, setTrashBusyId] = useState<string | null>(null);
  const [pendingPurge, setPendingPurge] = useState<TrashedPatternSummary | null>(null);
  const [purgeDialogError, setPurgeDialogError] = useState<string | null>(null);

  const loadPatterns = async (): Promise<void> => {
    setLoading(true);
    setMessage(null);
    try {
      setRecords((await getUserExportedPatterns(currentUser?.uid ?? null)).filter((record) => record.status !== 2));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (isEn ? 'Unable to load pattern history.' : '无法读取图纸记录。'));
    } finally {
      setLoading(false);
    }
  };

  const loadTrash = async (): Promise<void> => {
    if (!currentUser) {
      setTrashRecords([]);
      return;
    }
    setTrashLoading(true);
    setMessage(null);
    try {
      setTrashRecords(await getTrashedPatterns(currentUser.uid));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (isEn ? 'Unable to load the recycle bin.' : '无法读取回收站。'));
    } finally {
      setTrashLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) void loadPatterns();
  }, [isOpen, currentUser?.uid]);

  useEffect(() => {
    if (isOpen && section === 'trash') void loadTrash();
  }, [isOpen, section, currentUser?.uid]);

  const handleContinueEditing = async (record: ExportedPatternRecord): Promise<void> => {
    const request = ++editRequestRef.current;
    setBusyId(record.id);
    setMessage(null);
    try {
      const project = await getPatternProject(record.id, currentUser?.uid ?? null);
      if (request !== editRequestRef.current) return;
      const accepted = await continueEditingRef.current(project);
      if (request === editRequestRef.current && accepted !== false) onClose();
    } catch (error) {
      if (request === editRequestRef.current) setMessage(error instanceof Error ? error.message : (isEn ? 'Pattern data is damaged.' : '图纸数据损坏，无法恢复。'));
    } finally {
      if (request === editRequestRef.current) setBusyId(null);
    }
  };

  const ensureCloudSaved = async (record: ExportedPatternRecord): Promise<ExportedPatternRecord | null> => {
    if (!currentUser) {
      setMessage(isEn ? 'Please sign in before saving to the cloud.' : '请先登录后再保存到云端。');
      onOpenAuthModal();
      return null;
    }
    if (record.hasCloudCopy && record.userId === currentUser.uid) {
      return record;
    }
    setBusyId(record.id);
    setMessage(null);
    try {
      const syncedRecord = await retryPatternCloudSync(record.id, currentUser.uid);
      await loadPatterns();
      setMessage(isEn ? 'Saved to your cloud gallery.' : '已保存到云端图库。');
      return syncedRecord;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (isEn ? 'Cloud save failed.' : '云端保存失败。'));
      return null;
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncToCurrentAccount = async (record: ExportedPatternRecord): Promise<void> => {
    await ensureCloudSaved(record);
  };

  const handleDeleteLocal = async (record: ExportedPatternRecord): Promise<void> => {
    setBusyId(record.id);
    setDeleteDialogError(null);
    setMessage(null);
    try {
      await deleteLocalExportedPatternCopy(record.id, currentUser?.uid ?? null);
      await loadPatterns();
      setPendingDelete(null);
    } catch (error) {
      setDeleteDialogError(error instanceof Error ? error.message : (isEn ? 'Delete failed.' : '删除失败。'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteCloudAndLocal = async (record: ExportedPatternRecord): Promise<void> => {
    setBusyId(record.id);
    setDeleteDialogError(null);
    setMessage(null);
    try {
      await deleteCloudExportedPatternAndLocal(record.id, currentUser?.uid ?? null);
      await loadPatterns();
      setPendingDelete(null);
      setMessage(isEn
        ? 'Moved to the recycle bin. Restore it within 7 days from the Recycle Bin tab.'
        : '已移入回收站，7 天内可在「回收站」标签页恢复。');
    } catch (error) {
      setDeleteDialogError(error instanceof Error ? error.message : (isEn ? 'Delete failed.' : '删除失败。'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreTrash = async (item: TrashedPatternSummary): Promise<void> => {
    if (!currentUser) return;
    setTrashBusyId(item.id);
    setMessage(null);
    try {
      await restoreTrashedPattern(item.id, currentUser.uid);
      await loadTrash();
      await loadPatterns();
      setMessage(isEn
        ? `Restored "${item.title}" to your library.`
        : `「${item.title}」已恢复到我的图库。`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (isEn ? 'Restore failed.' : '恢复失败。'));
    } finally {
      setTrashBusyId(null);
    }
  };

  const handlePurgeTrash = async (item: TrashedPatternSummary): Promise<void> => {
    if (!currentUser) return;
    setTrashBusyId(item.id);
    setPurgeDialogError(null);
    try {
      await purgeTrashedPattern(item.id, currentUser.uid);
      setPendingPurge(null);
      await loadTrash();
      setMessage(isEn
        ? `Permanently deleted "${item.title}".`
        : `「${item.title}」已彻底删除。`);
    } catch (error) {
      setPurgeDialogError(error instanceof Error ? error.message : (isEn ? 'Permanent delete failed.' : '彻底删除失败。'));
    } finally {
      setTrashBusyId(null);
    }
  };

  const trashRemainingDays = (item: TrashedPatternSummary): number =>
    Math.max(0, Math.ceil((item.purgeAt - Date.now()) / 86_400_000));

  const handleSetVisibility = async (record: ExportedPatternRecord, visibility: CommunityPostVisibility): Promise<void> => {
    if (!record.communityPost) return;
    setBusyId(record.id);
    setPublicationDialogError(null);
    try {
      const result = await setCommunityPostVisibility(record.communityPost.id, visibility);
      if (!result.ok) throw new Error(result.error ?? (isEn ? 'Visibility update failed.' : '可见范围更新失败。'));
      setPublicationTarget(null);
      await loadPatterns();
      setMessage(visibility === 'public' ? (isEn ? 'Published publicly; the library copy remains.' : '作品已公开，仍保留在图库。') : (isEn ? 'Switched to private; the library copy remains.' : '作品已转为私密，仍保留在图库。'));
    } catch (error) {
      setPublicationDialogError(error instanceof Error ? error.message : (isEn ? 'Visibility update failed.' : '可见范围更新失败。'));
    } finally {
      setBusyId(null);
    }
  };

  const handleWithdraw = async (record: ExportedPatternRecord): Promise<void> => {
    if (!record.communityPost) return;
    setBusyId(record.id);
    setPublicationDialogError(null);
    try {
      const result = await withdrawCommunityPost(record.communityPost.id);
      if (!result.ok) throw new Error(result.error ?? (isEn ? 'Withdrawal failed.' : '撤回失败。'));
      setPublicationTarget(null);
      await loadPatterns();
      setMessage(isEn ? 'Withdrawn from Community; the library copy remains.' : '作品已从豆社撤回，工程仍保留在图库。');
    } catch (error) {
      setPublicationDialogError(error instanceof Error ? error.message : (isEn ? 'Withdrawal failed.' : '撤回失败。'));
    } finally {
      setBusyId(null);
    }
  };

  const startRename = (record: ExportedPatternRecord): void => {
    setEditingId(record.id);
    setDraftTitle(record.title);
    setMessage(null);
  };

  const cancelRename = (): void => {
    setEditingId(null);
    setDraftTitle('');
  };

  const handleRename = async (record: ExportedPatternRecord): Promise<void> => {
    let title: string;
    try {
      title = normalizePatternTitle(draftTitle);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (isEn ? 'Invalid pattern name.' : '图纸名称不合法。'));
      return;
    }
    setBusyId(record.id);
    setMessage(null);
    try {
      const updated = await renameExportedPattern(record, currentUser?.uid ?? null, title);
      setRecords((current) => current.map((item) => item.id === record.id ? {
        ...item,
        title: updated.title,
        updatedAt: updated.updatedAt,
        syncState: updated.syncState,
      } : item));
      cancelRename();
      // 名称统一（反向）：已发布作品的图库改名同步豆社标题；先拉详情防清空已有简介/标签。
      if (record.communityPost) {
        try {
          const detail = await fetch(`/api/community/posts/detail?id=${encodeURIComponent(record.communityPost.id)}`, { credentials: 'include' });
          if (!detail.ok) throw new Error(isEn ? 'Failed to load post details.' : '作品详情拉取失败');
          const body = await detail.json() as { data?: { post?: { description?: string; visibility?: 'public' | 'private'; tags?: string[] } } };
          const post = body.data?.post;
          const sync = await editCommunityPattern({ postId: record.communityPost.id, metadata: {
            title,
            description: post?.description ?? '',
            visibility: post?.visibility ?? record.communityPost.visibility,
            tags: Array.isArray(post?.tags) ? post!.tags! : [],
          } });
          if (sync.ok === false) throw new Error(sync.error);
        } catch (error) {
          setMessage(isEn
            ? `Renamed locally, but syncing the community title failed: ${error instanceof Error ? error.message : 'retry'}.`
            : `图库已改名，但同步豆社标题失败：${error instanceof Error ? error.message : '请重试'}。`);
        }
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (isEn ? 'Rename failed.' : '重命名失败。'));
    } finally {
      setBusyId(null);
    }
  };

  const openEditDialog = async (record: ExportedPatternRecord): Promise<void> => {
    if (!currentUser) return;
    const publication = record.communityPost;
    if (!publication) return;
    setEditingError(null);
    // 预填以社区详情为准：本地 record.title 是 works 表的作品名，编辑改的是 community_posts.title，
    // 详情响应的 post.title 才是当前社区名；拉取失败回落本地快照。
    let title = record.title;
    let description = publication.description ?? '';
    let tags = publication.tags ?? [];
    try {
      const detail = await fetch(`/api/community/posts/detail?id=${encodeURIComponent(publication.id)}`, { credentials: 'include' });
      if (detail.ok) {
        const body = await detail.json() as { data?: { post?: { title?: string; description?: string; tags?: string[] } } };
        const post = body.data?.post;
        if (post) {
          if (typeof post.title === 'string' && post.title.trim().length > 0) title = post.title;
          description = post.description ?? description;
          tags = Array.isArray(post.tags) ? post.tags : tags;
        }
      }
    } catch { /* 拉取失败回落本地快照，用户可现场修改 */ }
    setEditingPost({
      id: publication.id,
      patternId: record.id,
      title,
      description,
      visibility: publication.visibility,
      tags,
    });
  };

  const handleEditSubmit = async (metadata: CommunityPublicationMetadata): Promise<void> => {
    if (!editingPost || !currentUser || editingBusy) return;
    setEditingBusy(true);
    setEditingError(null);
    try {
      const result = await editCommunityPattern({ postId: editingPost.id, metadata });
      if (result.ok === false) { setEditingError(result.error); return; }
      // 名称统一：编辑标题同步图库图纸记录（与 UserProfileModal 同口径）。失败不回滚豆社修改。
      let renameWarning: string | null = null;
      const record = records.find((item) => item.communityPost?.id === editingPost.id || item.id === editingPost.patternId);
      if (record && record.title !== metadata.title) {
        try {
          await renameExportedPattern(record, currentUser.uid, metadata.title);
        } catch (error) {
          renameWarning = error instanceof Error ? error.message : '图库改名失败';
        }
      }
      setRecords((current) => current.map((item) => item.communityPost?.id === editingPost.id || item.id === editingPost.patternId ? {
        ...item,
        title: metadata.title,
        communityPost: {
          ...item.communityPost,
          visibility: metadata.visibility,
          description: metadata.description,
          tags: metadata.tags,
        },
      } : item));
      setEditingPost(null);
      setMessage(renameWarning
        ? (isEn ? `Saved, but renaming the library pattern failed: ${renameWarning}.` : `豆社作品已更新，但图库图纸改名未成功：${renameWarning}。`)
        : (isEn ? 'Changes saved. The community page reflects them immediately.' : '修改已保存，社区页面立即生效。'));
      void loadPatterns();
    } catch (error) {
      setEditingError(error instanceof Error ? error.message : (isEn ? 'Save failed.' : '保存失败。'));
    } finally {
      setEditingBusy(false);
    }
  };

  const openPublishDialog = (record: ExportedPatternRecord): void => {
    if (!currentUser) {
      setMessage(isEn ? 'Please sign in before publishing.' : '请先登录后再发布。');
      onOpenAuthModal();
      return;
    }
    if ((record.status ?? 0) === 2) return;
    if (!isCompletionUnlocked(record)) {
      setMessage(isEn ? 'Complete the pattern to unlock publishing.' : '完成图纸后解锁发布。');
      return;
    }
    setPublishTarget(record);
    setPublishTitle(record.title.trim().slice(0, 60));
    setPublishDescription('');
    setPublishVisibility('public');
    setPublishTags([]);
    setPublishTagDraft('');
    setPublishError(null);
  };

  useEffect(() => {
    if (!isOpen || !initialPublishRecord) return;
    openPublishDialog(initialPublishRecord);
  }, [isOpen, initialPublishRecord]);

  const addPublishTag = (value: string): void => {
    const tag = value.trim();
    if (!tag) return;
    if (tag.length > COMMUNITY_MAX_TAG_LENGTH) {
      setPublishError(isEn ? `Each tag must be within ${COMMUNITY_MAX_TAG_LENGTH} characters.` : `每个标签不能超过 ${COMMUNITY_MAX_TAG_LENGTH} 个字符。`);
      return;
    }
    if (publishTags.some((item) => item === tag)) {
      setPublishTagDraft('');
      return;
    }
    if (publishTags.length >= COMMUNITY_MAX_TAGS) {
      setPublishError(isEn ? `You can add up to ${COMMUNITY_MAX_TAGS} tags.` : `最多可添加 ${COMMUNITY_MAX_TAGS} 个标签。`);
      return;
    }
    setPublishTags((current) => [...current, tag]);
    setPublishTagDraft('');
    setPublishError(null);
  };

  const togglePublishTag = (tag: string): void => {
    if (publishTags.includes(tag)) {
      setPublishTags((current) => current.filter((item) => item !== tag));
      setPublishError(null);
      return;
    }
    addPublishTag(tag);
  };

  const closePublishDialog = (): void => {
    if (busyId) return;
    setPublishTarget(null);
    setPublishError(null);
  };

  const handlePublish = async (): Promise<void> => {
    if (!publishTarget || !currentUser || busyId || publishRequestRef.current) return;
    const title = publishTitle.trim();
    const description = publishDescription.trim();
    const tags: string[] = Array.from(new Set<string>(publishTags.map((tag) => tag.trim()).filter((tag): tag is string => tag.length > 0)));
    if (title.length < 1 || title.length > 60) {
      setPublishError(isEn ? 'A work name must contain 1 to 60 characters.' : '作品名称需为 1 至 60 个字符。');
      return;
    }
    if (description.length > 500) {
      setPublishError(isEn ? 'Description must be within 500 characters.' : '作品简介不能超过 500 个字符。');
      return;
    }
    if (tags.length > COMMUNITY_MAX_TAGS || tags.some((tag) => tag.length > COMMUNITY_MAX_TAG_LENGTH)) {
      setPublishError(isEn ? 'Tags do not meet the publishing limits.' : '标签不符合发布限制。');
      return;
    }
    const record = publishTarget;
    if (!isCompletionUnlocked(record)) {
      setPublishError(isEn ? 'Complete the pattern to unlock publishing.' : '完成图纸后解锁发布。');
      return;
    }
    const publishToken = Symbol(record.id);
    const sessionEpoch = sessionEpochRef.current;
    const isCurrentSession = () => sessionEpochRef.current === sessionEpoch && currentUserRef.current?.uid === currentUser.uid;
    publishRequestRef.current = publishToken;
    setBusyId(record.id);
    setMessage(null);
    setPublishError(null);
    try {
      const result = await publishCommunityPattern({
        record,
        metadata: { title, description, visibility: publishVisibility, tags },
        currentUserId: currentUser.uid,
        isSessionCurrent: isCurrentSession,
      });
      if (!isCurrentSession()) return;
      if (result.ok === false) {
        setPublishError(result.error);
        return;
      }
      const publishedRecord = result.record;
      setRecords((current) => {
        const matchedSyncedRecord = current.some((item) => item.id === publishedRecord.id);
        return current.map((item) => item.id === publishedRecord.id || (!matchedSyncedRecord && item.id === record.id) ? publishedRecord : item);
      });
      setPublishTarget(null);
      setPublishTitle('');
      setPublishDescription('');
      setPublishTags([]);
      setMessage(publishVisibility === 'public'
        ? (isEn ? 'Published to the community. Open Community to view it. The project remains in My Library.' : '作品已发布到社区，可前往社区查看，工程仍保留在我的图库。')
        : (isEn ? 'Published privately. It will not appear in the public community list. The project remains in My Library.' : '作品已私密发布，不会出现在公开社区列表，工程仍保留在我的图库。'));
      void result.localMark.then((outcome) => {
        if (outcome === 'warning' && isCurrentSession()) setMessage(isEn
          ? 'Published, but the local library state could not be updated. Please refresh.'
          : '已发布，图库本地状态更新失败，请刷新');
      });
    } finally {
      if (publishRequestRef.current === publishToken) publishRequestRef.current = null;
      if (isCurrentSession()) setBusyId(null);
    }
  };
  const libraryRecords = records.filter((record) => record.status !== 2
    && (record.userId === null || record.userId === currentUser?.uid));
  const publishedRecords = currentUser
    ? libraryRecords.filter((record) => isCommunityPublished(record) && record.userId === currentUser.uid)
    : [];
  const visibleRecords = section === 'library' ? libraryRecords : publishedRecords;

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4">
      <section className="w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900 text-slate-200 shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-800 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Database className="h-5 w-5 shrink-0 text-sky-400" />
              <h3 className="text-sm font-bold text-white">{isEn ? 'Editable pattern history' : '可编辑图纸记录'}</h3>
            </div>
            <p className="mt-1 text-[11px] leading-5 text-slate-400">
              {isEn
                ? 'Every record contains the full grid and palette. Previews are never used to recover a pattern.'
                : '每条记录都保存完整网格和色板，可继续编辑和高清导出；预览图不参与图纸恢复。'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => { if (!busyId) onClose(); }}
            disabled={Boolean(busyId)}
            aria-disabled={Boolean(busyId)}
            className="p-2 text-slate-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-slate-400"
            title={isEn ? 'Close' : '关闭'}
            aria-label={isEn ? 'Close gallery' : '关闭图库'}
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/60 px-4 py-2.5 text-[11px]">
          <span className="text-slate-400">
            {isEn
              ? `Cloud quota: Free 10, VIP 20, Merchant VIP 25. Local records are kept by this browser until its storage is cleared.`
              : '云端数量：免费 10 条、VIP 20 条、商家 VIP 25 条。本机记录不设人为数量上限，直到浏览器清理站点数据。'}
          </span>
          <button onClick={() => void loadPatterns()} className="inline-flex shrink-0 items-center gap-1 text-sky-300 hover:text-sky-200" disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {isEn ? 'Refresh' : '刷新'}
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-2">
          <button onClick={() => setSection('library')} className={`rounded-md px-3 py-1.5 text-xs font-bold ${section === 'library' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'}`}>
            {isEn ? `My Library (${libraryRecords.length})` : `我的图库 (${libraryRecords.length})`}
          </button>
          <button onClick={() => setSection('published')} className={`rounded-md px-3 py-1.5 text-xs font-bold ${section === 'published' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'}`}>
            {isEn ? `Published works (${publishedRecords.length})` : `已发布作品 (${publishedRecords.length})`}
          </button>
          <button
            onClick={() => setSection('trash')}
            className={`ml-auto inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold ${section === 'trash' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'}`}
            title={isEn ? 'Deleted works are kept for 7 days before being removed for good.' : '删除的作品保留 7 天，之后自动清除。'}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {isEn ? `Recycle Bin (${trashRecords.length})` : `回收站 (${trashRecords.length})`}
          </button>
        </div>

        {message && (
          <div className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{message}</span>
          </div>
        )}

        <main className="min-h-[300px] flex-1 overflow-y-auto bg-slate-950 p-4">
          {section === 'trash' ? (
            trashLoading ? (
              <div className="flex h-48 flex-col items-center justify-center gap-3 text-slate-400">
                <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
                <span>{isEn ? 'Loading the recycle bin...' : '正在读取回收站...'}</span>
              </div>
            ) : trashRecords.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-700 text-center text-slate-500">
                <Trash2 className="h-7 w-7" />
                <span>{isEn ? 'The recycle bin is empty.' : '回收站是空的。'}</span>
                <span className="text-[11px] text-slate-600">{isEn ? 'Deleted works stay here for 7 days before being removed for good.' : '删除的作品在这里保留 7 天，之后自动清除。'}</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {trashRecords.map((item) => {
                  const busy = trashBusyId === item.id;
                  const remainingDays = trashRemainingDays(item);
                  return (
                    <article key={item.id} className="flex flex-col justify-between overflow-hidden rounded-lg border border-amber-900/60 bg-slate-900">
                      <div className="flex items-center gap-3 p-3">
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded border border-slate-800 bg-slate-950">
                          {item.thumbnailUrl
                            ? <img src={item.thumbnailUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                            : <Image className="h-5 w-5 text-slate-600" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="truncate text-sm font-bold text-slate-100">{item.title}</h4>
                          <p className="mt-0.5 text-[10px] text-slate-500">
                            {item.width} x {item.height} · {item.totalBeads} {isEn ? 'beads' : '颗'}
                          </p>
                          <p className="mt-0.5 text-[10px] text-slate-500">
                            {isEn ? 'Deleted' : '删除于'} {formatChinaDate(item.deletedAt, true)}
                          </p>
                        </div>
                      </div>
                      <div className="px-3 pb-1">
                        <p className={`text-[10px] font-bold ${remainingDays <= 1 ? 'text-rose-300' : 'text-amber-300'}`}>
                          {remainingDays <= 0
                            ? (isEn ? 'Purge is due; it will be removed soon.' : '即将清除，请尽快恢复。')
                            : (isEn ? `${remainingDays} day(s) left before permanent removal.` : `${remainingDays} 天后自动清除`)}
                        </p>
                      </div>
                      <div className="m-3 mt-2 grid grid-cols-2 gap-2">
                        <button
                          onClick={() => void handleRestoreTrash(item)}
                          disabled={busy}
                          className="inline-flex items-center justify-center gap-1 rounded-md bg-emerald-600 px-2 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                          {isEn ? 'Restore' : '恢复'}
                        </button>
                        <button
                          onClick={() => { setPurgeDialogError(null); setPendingPurge(item); }}
                          disabled={busy}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-700 px-2 py-2 text-xs font-bold text-slate-300 hover:border-rose-500/60 hover:text-rose-300 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {isEn ? 'Delete forever' : '彻底删除'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : loading ? (
            <div className="flex h-48 flex-col items-center justify-center gap-3 text-slate-400">
              <Loader2 className="h-7 w-7 animate-spin text-sky-400" />
              <span>{isEn ? 'Loading editable patterns...' : '正在读取可编辑图纸...'}</span>
            </div>
          ) : visibleRecords.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-700 text-center text-slate-500">
              <HardDrive className="h-7 w-7" />
              <span>{section === 'library' ? (isEn ? 'My Library has 0 projects.' : '我的图库工程为 0。') : (isEn ? 'Published works are 0.' : '已发布作品为 0。')}</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {visibleRecords.map((record) => {
                const busy = busyId === record.id;
                const canBindToCurrentAccount = requiresExplicitCloudBinding(record, currentUser?.uid ?? null);
                const deletionActions = patternDeletionActions(record);
                return (
                  <article key={record.id} className="flex min-h-48 flex-col justify-between overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
                    <PatternCover record={record} userId={currentUser?.uid ?? null} />
                    <div>
                      <div className="flex items-start justify-between gap-2 px-3 pt-3">
                        {editingId === record.id ? (
                          <div className="flex min-w-0 flex-1 items-center gap-1">
                            <input
                              value={draftTitle}
                              onChange={(event) => setDraftTitle(event.target.value)}
                              maxLength={200}
                              autoFocus
                              className="min-w-0 flex-1 rounded border border-sky-500/60 bg-slate-950 px-2 py-1 text-sm text-slate-100 outline-none"
                              aria-label={isEn ? 'Pattern name' : '图纸名称'}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') void handleRename(record);
                                if (event.key === 'Escape') cancelRename();
                              }}
                            />
                            <button onClick={() => void handleRename(record)} disabled={busy} className="p-1.5 text-emerald-300 hover:text-emerald-200 disabled:opacity-50" title={isEn ? 'Save name' : '保存名称'}>
                              <Check className="h-4 w-4" />
                            </button>
                            <button onClick={cancelRename} disabled={busy} className="p-1.5 text-slate-400 hover:text-white disabled:opacity-50" title={isEn ? 'Cancel rename' : '取消重命名'}>
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex min-w-0 flex-1 items-center gap-1">
                            <h4 className="min-w-0 flex-1 truncate text-sm font-bold text-slate-100" title={record.title}>{record.title}</h4>
                            <button onClick={() => startRename(record)} disabled={busy} className="shrink-0 p-1 text-slate-400 hover:text-sky-300 disabled:opacity-50" title={isEn ? 'Rename' : '重命名'}>
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusClass(record.syncState)}`}>
                          {record.syncState === 'synced' ? <CheckCircle2 className="h-3 w-3" /> : <Cloud className="h-3 w-3" />}
                          {statusLabel(record.syncState, isEn)}
                        </span>
                      </div>
                      <div className="mx-3 mt-3 flex items-center gap-2 rounded-md bg-slate-950 p-2 text-[11px] text-slate-300">
                        <Grid className="h-4 w-4 text-sky-400" />
                        <span>{record.width} x {record.height}</span>
                        <span className="text-slate-600">|</span>
                        <span>{record.totalBeads} {isEn ? 'beads' : '颗'}</span>
                      </div>
                      <div className="mx-3 mt-2 text-[10px] font-semibold text-emerald-300">
                        {isEn ? 'Cloud save and sync are free.' : '云端保存与同步均不收费。'}
                      </div>
                      <div className="mx-3 mt-2 text-[10px] text-slate-500">{formatChinaDate(record.updatedAt, true)}</div>
                      <div className={`mx-3 mt-2 text-[10px] font-bold ${isCommunityPublished(record) ? 'text-emerald-300' : 'text-sky-300'}`}>
                        {communityStatusLabel(record, isEn)}
                      </div>
                      {record.userId === null && (
                        <p className="mx-3 mt-2 text-[10px] leading-4 text-amber-300">{isEn ? 'Unbound account: stored on this device only.' : '未绑定账号，仅本机可用。'}</p>
                      )}
                      {record.syncError && <p className="mx-3 mt-2 line-clamp-2 text-[10px] leading-4 text-rose-300">{record.syncError}</p>}
                    </div>
                    <div className="m-3 grid grid-cols-2 gap-2">
                      <button
                        onClick={() => void handleContinueEditing(record)}
                        disabled={busy}
                        className="inline-flex items-center justify-center gap-1 rounded-md bg-sky-600 px-2 py-2 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-50"
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Grid className="h-3.5 w-3.5" />}
                        {isEn ? 'Edit' : '继续编辑'}
                      </button>
                      {canBindToCurrentAccount && (
                        <button
                          onClick={() => void handleSyncToCurrentAccount(record)}
                          disabled={busy}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/10 px-2 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
                        >
                          <Cloud className="h-3.5 w-3.5" />
                          {isEn ? 'Sync to this account' : '同步到当前账号'}
                        </button>
                      )}
                      {!isCommunityPublished(record) && (
                        <button
                          onClick={() => openPublishDialog(record)}
                          disabled={busy || !isCompletionUnlocked(record)}
                          title={!isCompletionUnlocked(record) ? (isEn ? 'Complete the pattern to unlock.' : '完成图纸后解锁') : undefined}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
                        >
                          <Compass className="h-3.5 w-3.5" />
                          {isEn ? 'Publish' : '发布到社区'}
                        </button>
                      )}
                      {isCommunityPublished(record) && record.communityPost && (
                        <>
                        <button
                          onClick={() => void openEditDialog(record)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/10 px-2 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/20"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          {isEn ? 'Edit listing' : '编辑作品'}
                        </button>
                        <button
                          onClick={() => setPublicationTarget(record)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/20"
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                          {isEn ? 'Publication settings' : '发布管理'}
                        </button>
                        </>
                      )}
                      {isCommunityPublished(record) && (
                        <button
                          onClick={onOpenCommunity}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/20"
                        >
                          <Compass className="h-3.5 w-3.5" />
                          {isEn ? 'Open community' : '进入社区'}
                        </button>
                      )}
                      {(record.syncState === 'failed' || record.syncState === 'pending') && record.userId === currentUser?.uid && (
                        <button
                          onClick={() => void handleSyncToCurrentAccount(record)}
                          disabled={busy}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                          {isEn ? 'Retry sync' : '重试同步'}
                        </button>
                      )}
                      {deletionActions.includes('local') && (
                        <button
                          onClick={() => { setDeleteDialogError(null); setPendingDelete({ record, scope: 'local' }); }}
                          disabled={busy}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-700 px-2 py-2 text-xs font-bold text-slate-300 hover:border-rose-500/60 hover:text-rose-300 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {isEn ? 'Delete local copy' : '删除本机副本'}
                        </button>
                      )}
                      {deletionActions.includes('cloud-and-local') && (
                        <button
                          onClick={() => { setDeleteDialogError(null); setPendingDelete({ record, scope: 'cloud' }); }}
                          disabled={busy}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-700 px-2 py-2 text-xs font-bold text-slate-300 hover:border-rose-500/60 hover:text-rose-300 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {record.hasLocalCopy ? (isEn ? 'Delete cloud and local' : '删除云端及本机') : (isEn ? 'Delete cloud record' : '删除云端记录')}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </main>
      </section>
      {publishTarget && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/75 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="publish-pattern-title" className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h4 id="publish-pattern-title" className="truncate text-base font-bold text-white">{isEn ? 'Publish work' : '发布作品'}</h4>
                <p className="mt-1 truncate text-xs text-slate-400">{publishTarget.title}</p>
                <p className="mt-1 text-[10px] text-emerald-300">
                  {isEn ? 'Cloud sync and publishing are free.' : '云端同步与发布均不收费。'}
                </p>
              </div>
              <button type="button" onClick={closePublishDialog} disabled={Boolean(busyId)} className="grid h-10 w-10 shrink-0 place-items-center text-slate-400 hover:text-white disabled:opacity-50" title={isEn ? 'Close' : '关闭'} aria-label={isEn ? 'Close' : '关闭'}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="mt-5 block text-xs font-bold text-slate-400">
              {isEn ? 'Work name' : '作品名称'}
              <input
                value={publishTitle}
                onChange={(event) => { setPublishTitle(event.target.value); setPublishError(null); }}
                maxLength={60}
                autoFocus
                disabled={Boolean(busyId)}
                className="mt-2 min-h-11 w-full rounded-md border border-slate-700 bg-slate-950 px-3 text-sm text-white outline-none focus:border-sky-400 disabled:opacity-60"
                aria-describedby="publish-name-help"
                onKeyDown={(event) => { if (event.key === 'Enter') void handlePublish(); }}
              />
            </label>
            <p id="publish-name-help" className="mt-2 text-[11px] text-slate-500">{isEn ? `${publishTitle.trim().length}/60 characters` : `${publishTitle.trim().length}/60 个字符`}</p>
            <label className="mt-4 block text-xs font-bold text-slate-400">
              {isEn ? 'Description' : '作品简介'}
              <textarea
                value={publishDescription}
                onChange={(event) => { setPublishDescription(event.target.value); setPublishError(null); }}
                maxLength={500}
                disabled={Boolean(busyId)}
                rows={3}
                className="mt-2 w-full resize-y rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm leading-5 text-white outline-none focus:border-sky-400 disabled:opacity-60"
                aria-describedby="publish-description-help"
              />
            </label>
            <p id="publish-description-help" className="mt-2 text-[11px] text-slate-500">{publishDescription.trim().length}/500</p>
            <fieldset className="mt-4">
              <legend className="text-xs font-bold text-slate-400">{isEn ? 'Visibility' : '可见范围'}</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(['public', 'private'] as const).map((visibility) => {
                  const selected = publishVisibility === visibility;
                  return (
                    <button
                      key={visibility}
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => { setPublishVisibility(visibility); setPublishError(null); }}
                      className={`min-h-11 rounded-md border px-2 text-xs font-bold transition-colors disabled:opacity-50 ${selected ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100' : 'border-slate-700 bg-slate-950 text-slate-400 hover:border-slate-500 hover:text-slate-200'}`}
                    >
                      {visibility === 'public' ? (isEn ? 'Public' : '公开') : (isEn ? 'Private' : '私密')}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <fieldset className="mt-4 min-w-0">
              <legend className="text-xs font-bold text-slate-400">{isEn ? `Tags (${publishTags.length}/${COMMUNITY_MAX_TAGS})` : `标签（${publishTags.length}/${COMMUNITY_MAX_TAGS}）`}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {COMMUNITY_TAG_OPTIONS.map((tag) => {
                  const selected = publishTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      disabled={Boolean(busyId) || (!selected && publishTags.length >= COMMUNITY_MAX_TAGS)}
                      onClick={() => togglePublishTag(tag)}
                      className={`min-h-9 max-w-full rounded-md border px-2 text-xs font-bold transition-colors disabled:opacity-40 ${selected ? 'border-sky-400 bg-sky-500/20 text-sky-100' : 'border-slate-700 bg-slate-950 text-slate-400 hover:border-slate-500 hover:text-slate-200'}`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 flex min-w-0 gap-2">
                <input
                  value={publishTagDraft}
                  onChange={(event) => { setPublishTagDraft(event.target.value); setPublishError(null); }}
                  maxLength={COMMUNITY_MAX_TAG_LENGTH}
                  disabled={Boolean(busyId) || publishTags.length >= COMMUNITY_MAX_TAGS}
                  placeholder={isEn ? 'Custom tag' : '自定义标签'}
                  className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-sky-400 disabled:opacity-60"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addPublishTag(publishTagDraft);
                    }
                  }}
                />
                <button type="button" onClick={() => addPublishTag(publishTagDraft)} disabled={Boolean(busyId) || !publishTagDraft.trim() || publishTags.length >= COMMUNITY_MAX_TAGS} className="shrink-0 rounded-md border border-sky-500/50 px-3 text-xs font-bold text-sky-200 hover:bg-sky-500/10 disabled:opacity-50">{isEn ? 'Add' : '添加'}</button>
              </div>
            </fieldset>
            {publishError && <div role="alert" className="mt-3 flex items-start gap-2 rounded-md border border-rose-500/40 bg-rose-950/50 p-3 text-xs leading-5 text-rose-200"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{publishError}</div>}
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button type="button" onClick={closePublishDialog} disabled={Boolean(busyId)} className="min-h-11 rounded-md border border-slate-700 text-sm font-bold text-slate-300 hover:text-white disabled:opacity-50">{isEn ? 'Cancel' : '取消'}</button>
              <button type="button" onClick={() => void handlePublish()} disabled={Boolean(busyId)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-emerald-600 px-3 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50">{busyId ? <Loader2 className="h-4 w-4 animate-spin" /> : <Compass className="h-4 w-4" />}{isEn ? 'Confirm publish' : '确认发布'}</button>
            </div>
          </section>
        </div>
      )}
      <PatternConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title={pendingDelete?.scope === 'cloud'
          ? (isEn ? 'Move this pattern to the recycle bin?' : '将这份图纸移入回收站？')
          : (isEn ? 'Delete this pattern copy?' : '确认删除这份图纸？')}
        description={pendingDelete
          ? pendingDelete.scope === 'local'
            ? (isEn ? 'Only the copy stored in this browser will be deleted. The cloud copy and any community publication remain unchanged.' : '只删除当前浏览器中的本地副本；云端图库和豆社发布状态不受影响。')
            : (isEn
              ? 'The cloud project and its local copy, if present, will be moved to the recycle bin and any linked community publication will be withdrawn. You can restore it within 7 days from the Recycle Bin tab.'
              : '云端工程及本机副本（如果有）将移入回收站，关联的豆社作品会同时撤回；7 天内可在「回收站」标签页恢复，超过 7 天将自动清除。')
          : ''}
        confirmLabel={pendingDelete?.scope === 'cloud' ? (isEn ? 'Move to recycle bin' : '移入回收站') : (isEn ? 'Delete' : '确认删除')}
        cancelLabel={isEn ? 'Cancel' : '取消'}
        busy={Boolean(pendingDelete && busyId === pendingDelete.record.id)}
        error={deleteDialogError}
        onClose={() => { if (!busyId) { setPendingDelete(null); setDeleteDialogError(null); } }}
        onConfirm={() => {
          if (!pendingDelete) return;
          if (pendingDelete.scope === 'local') void handleDeleteLocal(pendingDelete.record);
          else void handleDeleteCloudAndLocal(pendingDelete.record);
        }}
      />
      <PatternConfirmDialog
        isOpen={Boolean(pendingPurge)}
        title={isEn ? 'Delete this work forever?' : '彻底删除这个作品？'}
        description={pendingPurge
          ? (isEn
            ? `"${pendingPurge.title}" will be removed for good, including its grid data, previews and linked community posts. This cannot be undone.`
            : `「${pendingPurge.title}」将被永久删除，包括网格数据、预览图和关联的豆社帖子，无法恢复。`)
          : ''}
        confirmLabel={isEn ? 'Delete forever' : '彻底删除'}
        cancelLabel={isEn ? 'Cancel' : '取消'}
        busy={Boolean(pendingPurge && trashBusyId === pendingPurge.id)}
        error={purgeDialogError}
        onClose={() => { if (!trashBusyId) { setPendingPurge(null); setPurgeDialogError(null); } }}
        onConfirm={() => { if (pendingPurge) void handlePurgeTrash(pendingPurge); }}
      />
      <PatternPublishDialog
        record={null}
        editingPost={editingPost}
        busy={editingBusy}
        error={editingError}
        onClose={() => { if (!editingBusy) { setEditingPost(null); setEditingError(null); } }}
        onSubmit={(metadata) => { void handleEditSubmit(metadata); }}
      />
      <PatternPublicationDialog
        record={publicationTarget}
        busy={Boolean(publicationTarget && busyId === publicationTarget.id)}
        error={publicationDialogError}
        onClose={() => { if (!busyId) { setPublicationTarget(null); setPublicationDialogError(null); } }}
        onSetVisibility={(visibility) => {
          if (publicationTarget) void handleSetVisibility(publicationTarget, visibility);
        }}
        onWithdraw={() => {
          if (publicationTarget) void handleWithdraw(publicationTarget);
        }}
        onRepublish={() => {
          if (!publicationTarget) return;
          const record = publicationTarget;
          setPublicationTarget(null);
          setPublicationDialogError(null);
          openPublishDialog(record);
        }}
      />
    </div>
  );
};
