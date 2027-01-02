import {buildNaturalFinanceEvidence,transportNaturalEvidence,renderNaturalFinanceReply,naturalConsentMatches,naturalDecisionFor,type NaturalContextPreference} from '../ai/naturalFinance';
import {activeFinanceTask,taskForLocalAnswer,runFinancePlan,offlineFinancePlan,plannerText,validateEducationReply,type FinanceTaskState} from '../ai/contextualFinanceAgent';
import {validContextualLookup} from '../../supabase/functions/neko-ai/contextualAgent.mjs';
import { capitalDeploymentRequest, deploymentMarketBudget, type CapitalAllocationArtifact } from '../ai/localCapitalDeployment';
import { resolveMarketDecision, marketPlanFromLookup, mayNeedMarketTool, marketTools, composeMarketAnswer, resolveMarketReferenceLookup, marketReferenceFromLookup, marketSubjectFromLookup, type MarketPlan } from '../ai/marketIntelligence';
import { calculateOrderArtifact, findActiveOrderArtifact } from "../ai/orderArtifact";
import { runHybridAgent, hybridEligible } from "../ai/hybridAgent";
import { routeCoachMarket, contextualCloudReply, type CoachRoute } from '../ai/coachMarketRouter';
import { buildShareableCloudHistory } from '../ai/coachCloudContext';
import { answerFinanceInsight, financeInsightIntent } from '../ai/financeInsights';
import { answerInvestorCouncil } from '../ai/investorCouncil';
import { answerCoachMemory, resolvePreviousCapitalContext } from '../ai/coachMemory';
import { resolveSpendFollowup } from '../ai/localSpend';
import { answerVaultQuestion, answerVaultTool, localVaultIntent } from '../ai/localVaultAnswers';
import { resolveNekoPresence, type NekoPresence } from '../components/nekoPresence';
import { nekoAiClient, NekoAiQuotaError, NekoAiProviderError, privateNekoAi, hybridNekoAgent, contextualNekoAgent, naturalNekoAi, providerLabel, type NekoConnection } from '../services/nekoAiClient';
import { useOptionalAuthStore } from '../auth/AuthProvider';
// ============================================================================
// Coach — Gemini-style conversational financial advisor.
//
// Desktop: collapsible persistent thread sidebar + centered editorial chat
// canvas + floating multi-line prompt composer with upward strategy picker.
// Mobile (<900px): slide-over thread drawer + full-height chat + HIG targets.
// Grounded in the user's real encrypted vault via useLiveData (BYOK LLM or
// $0 on-device rule engine fallback).
// ============================================================================

import { useEffect, useMemo, useRef, useState } from 'react';
import { useVaultStore } from '../store/store';
import { useLiveData } from '../hooks/useLiveData';
import { coachAsk, applyAction as applyAiAction, type Action } from '../ai';
import type { CoachContext } from '../ai/coach';
import { splitCoachReading, attachCoachReadingIds } from '../ai/coachKnowledge';
import { publicFinanceReading } from '../../supabase/functions/neko-ai/financeKnowledge.mjs';
import type { CoachThread } from '../domain/types';
import {
  IArrowDown,
  IArrowUp,
  ICheck,
  IClose,
  ICopy,
  IImage,
  IPencil,
  IPlus,
  ISidebar,
  ISparkle,
  IX,
} from '../icons';
import Markdown from '../components/Markdown';
import { useToast } from '../components/Toast';
import { ValuationDetails } from '../components/ValuationDetails';
import { batchExpenseImage, extractImageExpenseBatch, payableImageExpenses, type ImageExpenseDraft } from '../ai/expenseImageBatch';
import { categorizeByDictionary } from '../ai/categorize';
import { ExpenseImageReview } from '../components/ExpenseImageReview';
import { attachmentImageType, compressImageToDataUrl, MAX_PHOTO_ATTACHMENT_BYTES, PHOTO_ATTACHMENT_ACCEPT } from '../lib/image';

/** Reply split: when thinking mode is ON the model leads with a "Thinking:"
 *  block of reasoning steps, then a blank line, then the answer. The chat
 *  never shows the reasoning (owner decision) — only the clean answer. */
function splitThinking(text: string): { thinking: string | null; answer: string } {
  const m = text.match(/^\s*thinking:?\s*\n([\s\S]*?)\n\n([\s\S]*)$/i);
  if (m && m[1].trim() && m[2].trim()) {
    return { thinking: m[1].trim(), answer: m[2].trim() };
  }
  return { thinking: null, answer: text };
}

const SUGGESTIONS: { title: string; prompt: string; tag: string }[] = [
  {
    title: 'Deploy new capital',
    prompt: 'Where should I put new money?',
    tag: 'Allocation',
  },
  {
    title: 'Portfolio health check',
    prompt: 'How is my portfolio allocated?',
    tag: 'Portfolio',
  },
  {
    title: 'Monthly spend audit',
    prompt: 'Am I overspending?',
    tag: 'Budget',
  },
  {
    title: 'Currency & FX exposure',
    prompt: 'What is my currency exposure?',
    tag: 'FX Risk',
  },
];

const EXTRA_PROMPT = 'If the market crashed, what survives?';

/** Verb-aware confirm-card copy for any of the 5 action types. */
function actionTitle(a: Action): string {
  switch (a.action) {
    case 'create_portfolio': return 'Create portfolio';
    case 'add_expense': return 'Log expense';
    case 'edit_expense': return 'Edit expense';
    case 'delete_expense': return 'Delete expense';
    case 'holding_patch': return 'Adjust holding';
    case 'add_holdings': return 'Add holdings';
    case 'sync_holdings': return 'Sync holdings';
  }
}

export function actionDetail(
  a: Action,
  expenses: Array<{
    id: string;
    merchant?: string;
    category?: string;
    originalAmount?: number;
    originalCurrency?: string;
    timestamp?: number;
  }> = [],
  holdings: Array<{
    id: string;
    symbol?: string;
    units?: number;
    averageEntryPrice?: number;
    holdingCurrency?: string;
  }> = [],
): string {
  switch (a.action) {
    case 'create_portfolio':
      return `${a.platformName} (${a.accountType}) · ${a.holdings.length} holding${a.holdings.length === 1 ? '' : 's'}`;
    case 'add_expense':
      return `${a.merchant} · ${a.category} · ${a.amount.toLocaleString()} ${a.currency} · via ${a.paymentMethod}`;
    case 'edit_expense': {
      // Name the actual row being changed (merchant — amount — date) plus
      // old → new values: with matched old transactions the confirm card is
      // the user's only chance to catch a wrong target (review I1).
      const e = expenses.find((x) => x.id === a.targetId);
      if (!e) return `expense ${a.targetId} · changing ${Object.keys(a.patches).join(', ')}`;
      const when = Number.isFinite(e.timestamp) ? new Date(e.timestamp!).toISOString().slice(0, 10) : '';
      const base = `${e.merchant || 'unknown'} — ${e.originalAmount} ${e.originalCurrency ?? ''}${when ? ` — ${when}` : ''}`;
      const changes: string[] = [];
      if (a.patches.amount !== undefined) changes.push(`${e.originalAmount} → ${a.patches.amount}`);
      if (a.patches.category !== undefined) changes.push(`${e.category} → ${a.patches.category}`);
      if (a.patches.merchant !== undefined) changes.push(`${e.merchant} → ${a.patches.merchant}`);
      if (a.patches.currency !== undefined) changes.push(`${e.originalCurrency} → ${a.patches.currency}`);
      if (a.patches.timestamp !== undefined) {
        changes.push(`${when} → ${new Date(a.patches.timestamp).toISOString().slice(0, 10)}`);
      }
      const others = Object.keys(a.patches).filter(
        (k) => !['amount', 'category', 'merchant', 'currency', 'timestamp'].includes(k),
      );
      if (others.length) changes.push(`changing ${others.join(', ')}`);
      return changes.length ? `${base} · ${changes.join(' · ')}` : base;
    }
    case 'delete_expense': {
      const e = expenses.find((x) => x.id === a.targetId);
      if (!e) return `expense ${a.targetId}`;
      const when = Number.isFinite(e.timestamp) ? new Date(e.timestamp!).toISOString().slice(0, 10) : '';
      return `${e.merchant || 'unknown'} — ${e.originalAmount} ${e.originalCurrency ?? ''}${when ? ` — ${when}` : ''}`;
    }
    case 'holding_patch': {
      const h = holdings.find((x) => x.id === a.targetId);
      if (!h) return `holding ${a.targetId} · changing ${Object.keys(a.patches).join(', ')}`;
      const changes: string[] = [];
      if (a.patches.units !== undefined) changes.push(`units ${h.units} → ${a.patches.units}`);
      if (a.patches.entryPrice !== undefined) {
        changes.push(`entry ${h.averageEntryPrice} → ${a.patches.entryPrice}`);
      }
      if (a.patches.symbol !== undefined) changes.push(`${h.symbol} → ${a.patches.symbol}`);
      if (a.patches.currency !== undefined) {
        changes.push(`${h.holdingCurrency} → ${a.patches.currency}`);
      }
      const others = Object.keys(a.patches).filter(
        (k) => !['units', 'entryPrice', 'symbol', 'currency'].includes(k),
      );
      if (others.length) changes.push(`changing ${others.join(', ')}`);
      return `${h.symbol ?? a.targetId} · ${changes.length ? changes.join(' · ') : 'no changes'}`;
    }
    case 'add_holdings':
      return `${a.holdings.length} holding${a.holdings.length === 1 ? '' : 's'} to an existing account`;
    case 'sync_holdings':
      return `${a.adds.length} new · ${a.patches.length} adjusted`;
  }
}

/** Relative "last updated" label for a thread row. */
function relTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  const m = Math.floor(diff / 60_000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

// ---------------------------------------------------------------------------
// ThreadSidebar — Gemini-style Recent threads panel (persistent on desktop,
// slide-over drawer on mobile). Preserves inline rename + 2-tap armed delete.
// ---------------------------------------------------------------------------

interface ThreadSidebarProps {
  open: boolean;
  threads: CoachThread[];
  activeId: string;
  engineLabel: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onCloseMobile: () => void;
  toast: (msg: string, kind?: 'ok' | 'err') => void;
}

function ThreadSidebar({
  open,
  threads,
  activeId,
  engineLabel,
  onSelect,
  onNew,
  onRename,
  onDelete,
  onCloseMobile,
  toast,
}: ThreadSidebarProps) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [armedDelete, setArmedDelete] = useState<string | null>(null);
  const deleteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (deleteTimer.current) clearTimeout(deleteTimer.current);
  }, []);

  const armDelete = (id: string) => {
    if (armedDelete === id) {
      const wasActive = id === activeId;
      onDelete(id);
      toast(wasActive ? 'Thread deleted. Switched to another chat.' : 'Thread deleted.', 'ok');
      setArmedDelete(null);
      if (deleteTimer.current) clearTimeout(deleteTimer.current);
      return;
    }
    setArmedDelete(id);
    if (deleteTimer.current) clearTimeout(deleteTimer.current);
    deleteTimer.current = setTimeout(() => setArmedDelete(null), 3000);
  };

  const sorted = [...threads].sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <>
      {open && (
        <div
          className="gem-backdrop"
          aria-hidden="true"
          onClick={onCloseMobile}
        />
      )}
      <aside className={`gem-sidebar${open ? ' open' : ''}`} aria-label="Chat history">
        <div className="gem-sidebar-top">
          <button
            type="button"
            className="gem-new-btn"
            onClick={() => {
              onNew();
              onCloseMobile();
            }}
          >
            <IPlus size={16} />
            <span>New chat</span>
          </button>
          <button
            type="button"
            className="gem-icon-btn gem-mobile-only"
            aria-label="Close sidebar"
            onClick={onCloseMobile}
          >
            <IClose size={16} />
          </button>
        </div>

        <div className="gem-sidebar-lbl">Recent</div>

        <div className="gem-thread-list">
          {sorted.map((t) => {
            const isActive = t.id === activeId;
            const isArmed = armedDelete === t.id;
            const isRenaming = renaming === t.id;
            return (
              <div
                key={t.id}
                className={`gem-thread${isActive ? ' active' : ''}`}
              >
                <div
                  className="gem-thread-main"
                  onClick={() => {
                    if (!isRenaming) {
                      onSelect(t.id);
                      onCloseMobile();
                    }
                  }}
                >
                  {isRenaming ? (
                    <input
                      value={renameText}
                      maxLength={80}
                      className="gem-rename-input"
                      onChange={(e) => setRenameText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && renameText.trim()) {
                          onRename(t.id, renameText.trim());
                          setRenaming(null);
                          toast(
                            renameText.length >= 80
                              ? 'Renamed (title capped at 80 characters).'
                              : 'Renamed.',
                            'ok',
                          );
                        }
                        if (e.key === 'Escape') setRenaming(null);
                      }}
                      autoFocus
                      onClick={(e) => e.stopPropagation()}
                    />
                  ) : (
                    <>
                      <span className="gem-thread-title">{t.title || 'New chat'}</span>
                      <span className="gem-thread-sub">
                        {relTime(t.updatedAt)} · {t.messages.length} msg
                      </span>
                    </>
                  )}
                </div>

                {!isRenaming && (
                  <div className="gem-thread-acts">
                    <button
                      type="button"
                      className="gem-thread-act"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenaming(t.id);
                        setRenameText(t.title);
                      }}
                      aria-label="Rename"
                      title="Rename chat"
                    >
                      <IPencil size={13} />
                    </button>
                    <button
                      type="button"
                      className={`gem-thread-act${isArmed ? ' armed' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        armDelete(t.id);
                      }}
                      aria-label="Delete thread"
                      title={isArmed ? 'Click again to delete' : 'Delete chat'}
                    >
                      {isArmed ? 'Confirm' : <IX size={13} />}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {sorted.length === 0 && (
            <p className="muted small" style={{ padding: '14px 10px', margin: 0 }}>No chats yet</p>
          )}
        </div>

        <div className="gem-sidebar-foot">
          <span className="gem-engine-dot" aria-hidden="true" />
          <span className="gem-engine-txt">{engineLabel}</span>
        </div>
      </aside>
    </>
  );
}

// ---------------------------------------------------------------------------
// Main CoachView
// ---------------------------------------------------------------------------

export function CoachView({ initialDraft = '', compact = false, onPresenceChange }: { initialDraft?: string; compact?: boolean; onPresenceChange?: (status: NekoPresence) => void }) {
  const store = useVaultStore();
  const accountId=useOptionalAuthStore()?.user?.id;
  const [privateModel,setPrivateModel]=useState('');
  const [privateState,setPrivateState]=useState<{subject:string; connection:NekoConnection; models:string[]}|null>(null);
  const [consent,setConsent]=useState<{subject:string;ref:string;model:string;text:string}|null>(null);
  const privateCurrent=privateState?.subject===accountId?privateState:null;
  const usingAdminModel=privateCurrent?.connection.source==='default';
  const selectedModel=usingAdminModel?(privateCurrent.connection.model ?? privateModel):privateModel;
  useEffect(()=>{
    if(!privateNekoAi || !accountId)return;
    let alive=true;
    let request=0;
    const refresh=()=>{
      const stamp=++request;
      void (async()=>{
        try {
          const connection=await nekoAiClient.connection();
          const fixed=connection.source==='default'&&connection.model;
          const result=connection.ref&&!fixed?await nekoAiClient.models():null;
          if(!alive||stamp!==request)return;
          if(result&&result.ref!==connection.ref){setPrivateState(null);return}
          const models=fixed?[fixed]:result?.models.map(m=>m.id)??[];
          setPrivateState({subject:accountId,connection,models});
          setPrivateModel(current=>models.includes(current)?current:models[0]??'');
        }catch{
          if(alive&&stamp===request)setPrivateState(null);
        }
      })();
    };
    refresh();
    window.addEventListener('focus',refresh);
    window.addEventListener('neko-ai-config-changed',refresh);
    return()=>{alive=false;window.removeEventListener('focus',refresh);window.removeEventListener('neko-ai-config-changed',refresh)};
  },[accountId]);

  const live = useLiveData();
  const { toast } = useToast();
  const { vault, coachMessages, activeCoachThread, coachThreads } = store;

  const [draft, setDraft] = useState(initialDraft);
  const [historyConsent,setHistoryConsent]=useState<{subject:string;scope:string;thread:string;fingerprint:string;text:string}|null>(null);
  const cloudScope=privateCurrent?.connection.ref&&selectedModel?JSON.stringify([privateCurrent.connection.ref,selectedModel]):'';
  const shareableHistory=useMemo(()=>privateNekoAi&&cloudScope?buildShareableCloudHistory(coachMessages,cloudScope,draft):[],[coachMessages,cloudScope,draft]);
  const historyFingerprint=JSON.stringify(shareableHistory);
  const historyApproved=!!accountId&&historyConsent?.subject===accountId&&historyConsent.scope===cloudScope&&historyConsent.thread===activeCoachThread&&historyConsent.fingerprint===historyFingerprint&&historyConsent.text===draft.trim();
  const [attach, setAttach] = useState<string | null>(null);
  const pending = store.coachPendingThreads.includes(activeCoachThread);
  const [pendingAction, setPendingAction] = useState<Action | null>(null);
  const [expenseReview, setExpenseReview] = useState<{ threadId: string; rows: ImageExpenseDraft[] } | null>(null);
  const consumedReview = useRef<NonNullable<typeof expenseReview> | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    !compact && (typeof window === 'undefined' || window.innerWidth >= 900),
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showScrollFab, setShowScrollFab] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const hasLLM = store.llmConfig != null;
  const llmAllowed = store.entitlements.has('llm-coach');
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const [presence, setPresence] = useState<{
    config: NonNullable<typeof store.llmConfig>;
    state: 'verified' | 'failed';
    at: number;
  } | null>(null);
  const [privatePresence, setPrivatePresence] = useState<{
    subject: string; ref: string; model: string; state: 'verified' | 'failed'; at: number; quota?: boolean;
  } | null>(null);
  const networkEpoch = useRef(0);
  useEffect(() => {
    if (privatePresence?.state !== 'verified') return;
    const timer = window.setTimeout(() => {
      setPrivatePresence(current => current === privatePresence ? null : current);
    }, Math.max(0, privatePresence.at + 60_000 - Date.now()));
    return () => window.clearTimeout(timer);
  }, [privatePresence]);
  useEffect(() => {
    if (presence?.state !== 'verified') return;
    const timer = window.setTimeout(() => {
      setPresence(current => current === presence ? null : current);
    }, Math.max(0, presence.at + 60_000 - Date.now()));
    return () => window.clearTimeout(timer);
  }, [presence]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    const connectionChanged = () => {
      networkEpoch.current += 1;
      setPresence(null);
      setPrivatePresence(null);
      update();
    };
    window.addEventListener('online', connectionChanged);
    window.addEventListener('offline', connectionChanged);
    update();
    return () => {
      window.removeEventListener('online', connectionChanged);
      window.removeEventListener('offline', connectionChanged);
    };
  }, []);

  // Grounded context for the coach engine.
  const ctx: CoachContext | null = useMemo(() => {
    if (!vault) return null;
    return {
      expenses: vault.expenses,
      accounts: vault.accounts,
      holdings: vault.holdings,
      quotes: live.quotes,
      prefs: vault.prefs,
      portfolio: live.portfolio,
      valuation: live.valuation,
      baselinePnl: live.baselinePnl,
      marketInsightsEnabled: store.isAdminUser,
      categories: store.categories,
      emergency: vault.emergency,
      fx: live.fx,
      contributions: vault.contributions ?? [],
      budgets: vault.budgets,
      recurring: vault.recurring,
      liabilities: vault.liabilities,
      goals: vault.savingsGoals,
      netWorthHistory: vault.netWorthHistory,
    };
  }, [vault, live.quotes, live.portfolio, live.valuation, live.baselinePnl, live.fx, store.categories, store.isAdminUser]);

  // Cloud can propose one lookup, but neither requests nor results may use
  // a different or no-longer-open vault after an asynchronous response.
  // A lock followed by unlock is a new vault session even if the account ID
  // is unchanged. Invalidate pending replies across that boundary, not on
  // ordinary quote/ledger rerenders.
  const vaultEpoch=useRef(0);
  const unlocked=!!vault;
  useEffect(()=>{vaultEpoch.current++;return ()=>{vaultEpoch.current++;}},[accountId,unlocked]);
  const activeVaultContext = useRef<{subject: string | undefined; context: CoachContext | null} | null>(null);
  useEffect(() => {
    activeVaultContext.current = {subject: accountId, context: ctx};
    return () => { activeVaultContext.current = null; };
  }, [accountId, ctx]);

  // The one-time choice lives in the user's encrypted preferences. It
  // applies across chats and sessions only for the same account, selected
  // provider configuration and permission version. Every individual
  // request still has a separate unlocked-vault and active-chat boundary.
  const [showNaturalPrivacy,setShowNaturalPrivacy]=useState(false);
  const naturalIdentity={subject:accountId??'',scope:cloudScope,thread:activeCoachThread??'',epoch:vaultEpoch.current};
  const naturalIdentityRef=useRef(naturalIdentity);
  naturalIdentityRef.current=naturalIdentity;
  const naturalPreference=vault?.prefs.naturalAiContextConsent??null;
  const naturalPreferenceRef=useRef<NaturalContextPreference|null>(naturalPreference);
  naturalPreferenceRef.current=naturalPreference;
  const naturalDecision=naturalDecisionFor(naturalPreference,naturalIdentity.subject,naturalIdentity.scope);
  const naturalReady=naturalNekoAi&&unlocked&&!!accountId&&!!cloudScope;
  const naturalAllowed=naturalReady&&online&&naturalDecision==='allow';
  function chooseNatural(decision:NaturalContextPreference['decision']){
    if(!naturalReady||!accountId||!cloudScope||!unlocked)return;
    const next:NaturalContextPreference={v:1,subject:accountId,scope:cloudScope,decision};
    naturalPreferenceRef.current=next;
    store.setPrefs({naturalAiContextConsent:next});
    setShowNaturalPrivacy(false);
  }
  useEffect(()=>{setShowNaturalPrivacy(false);},[accountId,cloudScope,unlocked]);
  // Scroll feed to bottom on new messages / thread switch / pending state.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = coachMessages.length || pending ? el.scrollHeight : 0;
    setShowScrollFab(false);
  }, [coachMessages.length, activeCoachThread, pending]);

  // Floating scroll-to-bottom button (ChatGPT-style): visible only while the
  // reader is scrolled up inside a long thread.
  const onFeedScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollFab((prev) => {
      const next = dist > 80;
      return prev === next ? prev : next;
    });
  };
  const scrollFeedToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduced ? 'auto' : 'smooth' });
  };

  // Auto-grow textarea cleanly up to 160px.
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(160, Math.max(24, ta.scrollHeight))}px`;
  }, [draft]);

  const pickImage = async (f: File | null) => {
    if (!f) return;
    if (f.size > MAX_PHOTO_ATTACHMENT_BYTES) {
      toast('That photo is over 25 MB. Choose a smaller photo and try again.', 'err');
      return;
    }
    const url = await compressImageToDataUrl(f);
    if (!url) {
      const type = attachmentImageType(f);
      toast(type?.startsWith('image/hei')
        ? 'This browser could not open the HEIC/HEIF photo. Export it as JPEG or use a screenshot.'
        : 'Could not read that photo in this browser. Try a JPEG or PNG screenshot.', 'err');
      return;
    }
    setAttach(url);
  };

  // Thinking mode follows the PLATFORM AI Provider's thinking level (admin-set
  // in Settings → AI Model Control). The old per-user Fast/Thinking toggle was
  // removed so every AI surface aligns on one setting.
  //   low → answer-first "fast" replies; medium/high → show reasoning.
  const coachThinking = (store.llmConfig?.thinking ?? 'medium') !== 'low';

  const send = async (text: string, image?: string) => {
    const q = text.trim();
    const img = image ?? attach;
    const expenseImage = batchExpenseImage(q, img ?? undefined, coachMessages);
    if ((!q && !img) || !ctx || pending) return;
    // Read only the active, unlocked vault. Never send this answer, its
    // underlying rows, or its question to a provider.
    const now=Date.now();
    const memoryAnswer=img?null:answerCoachMemory(q,coachThreads,activeCoachThread,now);
    const previous=img?null:resolvePreviousCapitalContext(q,coachThreads,activeCoachThread,coachMessages,now);
    const previousResult=previous?.question?answerVaultQuestion(previous.question,ctx,now,previous.history??[]):null;
    const previousAnswer=previous?.clarify??(previousResult?((/\b(?:aku|saya|lanjut|sebelumnya|gimana|kalau)\b/i.test(q)?'Aku menemukan pembahasan deposit lamamu. Aku pakai data portofolio sekarang, bukan angka lama.':'I found your previous deposit discussion. I’m using current recorded holdings rather than old balances.')+'\n\n'+previousResult):null);
    const insightAnswer=img?null:answerFinanceInsight(q,ctx,now);
    const councilAnswer=img?null:answerInvestorCouncil(q,ctx);
    const localIntent=localVaultIntent(q,coachMessages);
    let capitalArtifact:CapitalAllocationArtifact|undefined;
    const localAnswer=img || (!privateNekoAi && localIntent!=='capitalDeployment' && localIntent!=='resilience' && localIntent!=='portfolioOverview' && localIntent!=='marketInsights') ? null : answerVaultQuestion(q, ctx, now, coachMessages,a=>{capitalArtifact=a;});
    // The active private review dominates deposit memory / provider context.
    // Explicit single-factor shock calculations retain precedence over advice.
    const vaultAnswer=(localIntent==='marketInsights'||localIntent==='portfolioOverview')?localAnswer:localIntent==='resilience'?(insightAnswer??localAnswer):(memoryAnswer??previousAnswer??insightAnswer??localAnswer??councilAnswer);
    let route:CoachRoute=img?{kind:'cloud',hasActiveMarket:false}:routeCoachMarket(q,coachMessages,ctx.prefs.baseCurrency,vaultAnswer);
    const priorHistory=!naturalAllowed&&historyApproved&&draft.trim()===q?shareableHistory:[];
    const priorTask=contextualNekoAgent&&!img?activeFinanceTask(coachMessages):null;
    const directIntent=localVaultIntent(q,[]);
    const contextualCandidate=contextualNekoAgent&&!img&&!priorHistory.length&&!memoryAnswer&&!previousAnswer&&
      (route.kind==='cloud'||route.kind==='clarify'||(route.kind==='local'&&!!priorTask&&!directIntent&&!answerFinanceInsight(q,ctx,now)));
    const contextualRef=privateCurrent?.connection.ref;
    const contextAuthorized=!!contextualRef&&!!selectedModel&&!!accountId&&online&&
      (naturalAllowed||usingAdminModel||(consent?.subject===accountId&&consent.ref===contextualRef&&consent.model===selectedModel&&consent.text===q));
    const useContextual=contextualCandidate&&contextAuthorized;
    let offlineTask:FinanceTaskState|undefined;
    if(contextualNekoAgent&&!img&&route.kind==='local'&&directIntent&&!memoryAnswer&&!previousAnswer){
      const direct=taskForLocalAnswer(q,[],directIntent,null);
      if(direct&&(direct.frame.scope==='combined'||direct.frame.task==='portfolio_value'||direct.frame.task==='emergency_reserve')){
        const result=runFinancePlan({task:direct.frame.task,scope:direct.frame.scope,period:direct.frame.period,transition:'new',presentation:'brief',language:/\b(?:aku|saya|tolong|aset|dana)\b/i.test(q)?'id':'en'},q,coachMessages,ctx,now);
        if(result.kind==='local'){route={kind:'local',answer:result.text};offlineTask=result.state;}
      }
    }
    if(contextualCandidate&&!useContextual){
      const fallback=offlineFinancePlan(q,priorTask);
      if(fallback){
        const result=runFinancePlan(fallback,q,coachMessages,ctx,now);
        if(result.kind==='local'){route={kind:'local',answer:result.text};offlineTask=result.state;}
      }
    }
    const marketPlan=route.kind==='market'?route.plan:null;
    const priorOrder = findActiveOrderArtifact(coachMessages);
    const useHybrid = !useContextual && privateNekoAi && hybridNekoAgent && !img && !priorHistory.length &&
      hybridEligible(route,priorOrder,q) && (!vaultAnswer || route.kind==='market');
    const privateCapital=capitalDeploymentRequest(q,coachMessages);
    const canSendHybrid = useHybrid && (!vaultAnswer||privateCapital?.entryOnly===true) && online && !!accountId && !!privateCurrent?.connection.ref && !!selectedModel &&
      (usingAdminModel || (consent?.subject===accountId && consent.ref===privateCurrent?.connection.ref && consent.model===selectedModel && consent.text===q));
    if(!useContextual&&!useHybrid&&privateNekoAi&&route.kind==='cloud'&&route.hasActiveMarket&&(!privateCurrent?.connection.ref||!selectedModel||!accountId)){
      route={kind:'local',answer:route.clarification??'Which market detail would you like to check?'};
    }
    const cloudPairRef=!useContextual&&!useHybrid&&privateNekoAi&&route.kind==='cloud'&&cloudScope?cloudScope:undefined;
    if(!useContextual&&!useHybrid&&privateNekoAi && route.kind==='cloud'){
      const ref=privateCurrent?.connection.ref;
      if(img){toast('Use Scan receipt or Log expense to save an image. Chat sends text only.','err');return;}
      if(!ref||!selectedModel||!accountId){toast('The AI connection is unavailable right now. Try again in a moment.','err');return;}
      if(!naturalAllowed&&!usingAdminModel&&(consent?.subject!==accountId||consent.ref!==ref||consent.model!==selectedModel||consent.text!==q)){
        toast('Confirm that your typed message can be sent to your selected AI.','err');return;
      }
    }
    // Lazy first-thread creation: a brand-new vault has no coach thread, so
    // sending would otherwise silently no-op. Both updaters are functional
    // (add → push), so the queued order guarantees the thread exists when the
    // message lands.
    let threadId = activeCoachThread;
    if (!threadId) threadId = store.addCoachThread();
    setDraft('');
    setHistoryConsent(null);
    setAttach(null);
    setPendingAction(null);
    if (expenseImage) setExpenseReview(null);
    store.pushCoachMessageTo(threadId, { role: 'user', text: q, image: img ?? undefined, ...(cloudPairRef?{cloudConversationRef:cloudPairRef}:{}), at: Date.now() });
    const subject=accountId;
    const sendVaultEpoch=vaultEpoch.current;
    const isActive=()=>vaultEpoch.current===sendVaultEpoch&&activeVaultContext.current?.subject===subject&&!!activeVaultContext.current?.context;
    const naturalStillAllowed=()=>{
      const current={...naturalIdentityRef.current,epoch:vaultEpoch.current};
      // Handle a lazily-created first thread before React renders the
      // new identifier, without permitting later cross-chat responses.
      if(!activeCoachThread&&!current.thread)current.thread=threadId;
      return naturalAllowed&&isActive()&&navigator.onLine!==false
       &&naturalConsentMatches({subject:subject??'',scope:cloudScope,thread:threadId,epoch:sendVaultEpoch},current)
       &&naturalDecisionFor(naturalPreferenceRef.current,current.subject,current.scope)==='allow';
    };
    const synthesizeLocal=async(verifiedText:string,state?:FinanceTaskState,artifact?:CapitalAllocationArtifact)=>{
      if(!naturalStillAllowed()||!state||!contextualRef)return {text:verifiedText,source:'rules' as const};
      const current=activeVaultContext.current?.context;
      if(!current)return {text:verifiedText,source:'rules' as const};
      // Single-asset stress calculators have their own explicit assumptions.
      // Never substitute the generic crash scenario for an explicit shock.
      if(state.frame.task==='portfolio_resilience'&&financeInsightIntent(q)==='stress')return {text:verifiedText,source:'rules' as const};
      const projected=buildNaturalFinanceEvidence(state,current,Date.now(),artifact);
      const evidence=projected&&transportNaturalEvidence(projected);
      if(!evidence||!projected)return {text:verifiedText,source:'rules' as const};
      try{
        if(!naturalStillAllowed())return {text:verifiedText,source:'rules' as const};
        let reply:string|null=null;
        try {
          const answer=await nekoAiClient.naturalAnswer(contextualRef,selectedModel,q,evidence,true);
          if(!naturalStillAllowed())return {text:verifiedText,source:'rules' as const};
          reply=renderNaturalFinanceReply(answer.reply,projected,q);
        } catch(error) {
          // A confirmed invalid model response permits one repair. A network,
          // connection, quota or other uncertain failure never does.
          if(!(error instanceof NekoAiProviderError&&error.code==='provider_response_invalid'))throw error;
        }
        if(!reply&&naturalStillAllowed()){
          const correction=await nekoAiClient.naturalAnswer(contextualRef,selectedModel,q,evidence,true,true);
          if(!naturalStillAllowed())return {text:verifiedText,source:'rules' as const};
          reply=renderNaturalFinanceReply(correction.reply,projected,q);
        }
        if(!reply)throw Error('Unverified natural response');
        return {text:reply,source:'llm' as const};
      }catch(error){
        if(error instanceof NekoAiProviderError&&error.code==='connection_changed')window.dispatchEvent(new Event('neko-ai-config-changed'));
        return {text:'*Natural AI could not verify its response. Showing the on-device calculation instead.*\n\n'+verifiedText,source:'rules' as const};
      }
    };
    const executeLocalMarket=async(plan:MarketPlan)=>{
      const evidence=await marketTools.run(plan);
      const active=activeVaultContext.current;
      if(!isActive()||!active?.context||active.subject!==subject)throw new Error('inactive');
      const capital=capitalDeploymentRequest(q,coachMessages)??(route.kind==='market'?capitalDeploymentRequest(route.state.anchorQuestion??''):null);
      const currentLocal=capital?.entryOnly ? null : answerVaultQuestion(q,active.context,Date.now(),coachMessages);
      const budget=capital&&!capital.review?deploymentMarketBudget(capital,active.context):undefined;
      const direct=resolveMarketDecision(q,[],active.context.prefs.baseCurrency);
      const effectivePlan=budget?{...plan,orderBudget:direct.kind==='market'?direct.plan.orderBudget:undefined}:plan;
      return {evidence,text:composeMarketAnswer(currentLocal,effectivePlan,evidence,budget),artifact:calculateOrderArtifact(effectivePlan,evidence,budget)};
    };
    if(useContextual&&contextualRef){
      setConsent(null);store.markCoachPending(threadId);
      const requestEpoch=networkEpoch.current;
      const record=(state:'verified'|'failed',quota=false)=>{
        if(subject&&networkEpoch.current===requestEpoch&&navigator.onLine!==false&&isActive())
          setPrivatePresence({subject,ref:contextualRef,model:selectedModel,state,quota,at:Date.now()});
      };
      const emit=(text:string,state?:FinanceTaskState,artifact?:CapitalAllocationArtifact,orderArtifact?:NonNullable<ReturnType<typeof calculateOrderArtifact>>)=>{
        if(isActive())store.pushCoachMessageTo(threadId,{role:'coach',text,source:'rules',...(state?{financeTask:state}:{}),...(artifact?{capitalArtifact:artifact}:{}),...(orderArtifact?{orderArtifact}:{}),at:Date.now()});
      };
      const fallback=()=>{
        const current=activeVaultContext.current?.context;
        if(!isActive()||!current)return;
        const fp=offlineFinancePlan(q,priorTask);
        if(fp){const result=runFinancePlan(fp,q,coachMessages,current,Date.now());if(result.kind==='local'){emit(result.text,result.state,result.capitalArtifact);return;}}
        if(route.kind==='local'){emit(route.answer,taskForLocalAnswer(q,coachMessages,localIntent,priorTask)??undefined,capitalArtifact);return;}
        emit('I couldn’t verify the next step with the AI provider. Your recorded balances have not changed. Try again when the connection is available.');
      };
      try{
        // The only extra context is a closed enum task descriptor. Never pass
        // the prior answer, user/account labels, amounts, or vault rows.
        const reply=await nekoAiClient.contextualPlan(contextualRef,selectedModel,plannerText(q),priorTask?.frame??null);
        if(!isActive())return;
        const selected=validContextualLookup(reply.lookup);
        if(!selected)throw new Error('Invalid semantic plan');
        const current=activeVaultContext.current!.context!;
        const result=runFinancePlan(selected.args,q,coachMessages,current,Date.now());
        record('verified');
        if(result.kind==='local'){
          const natural=await synthesizeLocal(result.text,result.state,result.capitalArtifact);
          if(isActive())store.pushCoachMessageTo(threadId,{role:'coach',text:natural.text,source:natural.source,financeTask:result.state,...(result.capitalArtifact?{capitalArtifact:result.capitalArtifact}:{}),at:Date.now()});
          return;
        }
        if(result.kind==='clarify'||result.kind==='out_of_scope'){emit(result.text,result.kind==='out_of_scope'?{frame:{v:1,task:'education',scope:'none',period:'current'}}:undefined);return;}
        if(result.kind==='education'){
          // Public education only, with no vault tools and no raw prior local context.
          const answer=await nekoAiClient.chat(contextualRef,selectedModel,plannerText(q),false);
          if(!isActive())return;
          const validated=validateEducationReply(answer.reply);
          if(!validated)throw new Error('Unverified education answer');
          emit(attachCoachReadingIds(validated,publicFinanceReading(q).map(s=>s.id)),result.state);return;
        }
        const marketRoute=route.kind==='local'?routeCoachMarket(q,coachMessages,current.prefs.baseCurrency,null):route;
        const marketResult=await runHybridAgent({question:q,history:coachMessages,base:current.prefs.baseCurrency,route:marketRoute,market:executeLocalMarket,active:isActive,
          plan:async()=>({lookup:{name:'select_finance_task',args:{purpose:result.purpose}}}),
          explain:(msg,evidence)=>nekoAiClient.agentExplain(contextualRef,selectedModel,plannerText(msg),evidence)});
        if(marketResult&&isActive())emit(marketResult.text,result.state,undefined,marketResult.artifact??undefined);
        else fallback();
      }catch(error){
        record('failed',error instanceof NekoAiQuotaError);
        if(error instanceof NekoAiProviderError&&error.code==='connection_changed')window.dispatchEvent(new Event('neko-ai-config-changed'));
        fallback();
      }finally{store.clearCoachPending(threadId);}
      return;
    }
    if(useHybrid){
      setConsent(null);
      store.markCoachPending(threadId);
      const requestEpoch=networkEpoch.current;
      const ref=privateCurrent?.connection.ref;
      const record=(state:'verified'|'failed',quota=false)=>{
        if(ref&&subject&&networkEpoch.current===requestEpoch&&navigator.onLine!==false&&isActive())
          setPrivatePresence({subject,ref,model:selectedModel,state,quota,at:Date.now()});
      };
      const ask=async<T,>(call:()=>Promise<T>):Promise<T>=>{
        try{const result=await call();record('verified');return result;}
        catch(error){record('failed',error instanceof NekoAiQuotaError);if(error instanceof NekoAiProviderError&&error.code==='connection_changed')window.dispatchEvent(new Event('neko-ai-config-changed'));throw error;}
      };
      try{
        const result=await runHybridAgent({question:q,history:coachMessages,base:ctx.prefs.baseCurrency,route,market:executeLocalMarket,active:isActive,localVault:lookup=>{const current=activeVaultContext.current;return current?.context&&current.subject===subject?answerVaultTool(lookup,q,current.context,Date.now()):null;},
          ...(canSendHybrid&&ref?{plan:msg=>ask(()=>nekoAiClient.agentPlan(ref,selectedModel,msg)),explain:(msg,evidence)=>ask(()=>nekoAiClient.agentExplain(ref,selectedModel,msg,evidence))}:{})});
        if(result&&isActive())store.pushCoachMessageTo(threadId,{role:'coach',text:result.text,source:'rules',...(contextualNekoAgent?{financeTask:{frame:{v:1,task:result.artifact?'market_entry':route.kind==='market'?(route.plan.history?'market_history':'market_quote'):'order_instructions',scope:'none',period:'current'}} as FinanceTaskState}:{}),...(result.artifact?{orderArtifact:result.artifact}:{}),at:Date.now()});
      }catch{
        if(isActive())store.pushCoachMessageTo(threadId,{role:'coach',text:'Verified market data is unavailable right now. Try again in a moment.',source:'rules',at:Date.now()});
      }finally{store.clearCoachPending(threadId);}
      return;
    }
    if(route.kind==='clarify'){
      setConsent(null);
      store.pushCoachMessageTo(threadId,{role:'coach',text:route.message,source:'rules',at:Date.now()});
      return;
    }
    if(route.kind==='market'&&marketPlan){
      setConsent(null);
      store.markCoachPending(threadId);
      try {
        const result=await executeLocalMarket(marketPlan);
        if(isActive())store.pushCoachMessageTo(threadId,{role:'coach',text:result.text,source:'rules',...(contextualNekoAgent?{financeTask:{frame:{v:1,task:marketPlan.timing?'market_entry':marketPlan.history?'market_history':'market_quote',scope:'none',period:'current'}} as FinanceTaskState}:{}),...(result.artifact?{orderArtifact:result.artifact}:{}),at:Date.now()});
      } catch {
        if(isActive())store.pushCoachMessageTo(threadId,{role:'coach',text:marketPlan.id?'Data pasar tidak tersedia saat ini. Coba lagi nanti.':'Market data is unavailable right now. Try again in a moment.',source:'rules',at:Date.now()});
      } finally {store.clearCoachPending(threadId);}
      return;
    }
    if (route.kind==='local') {
      setConsent(null);
      let state=contextualNekoAgent?(offlineTask??taskForLocalAnswer(q,coachMessages,localIntent,priorTask)):null;
      let verified=route.answer,artifact=capitalArtifact&&route.answer===localAnswer?capitalArtifact:undefined;
      if(naturalAllowed&&state&&!memoryAnswer&&!previousAnswer){
        if(!offlineTask){
          const transition=priorTask&&state.frame.task.startsWith('portfolio_')&&priorTask.frame.task.startsWith('portfolio_')?'continue':'new';
          const result=runFinancePlan({task:state.frame.task,scope:state.frame.scope,period:state.frame.period,transition,presentation:'brief',language:/\b(?:aku|saya|tolong|dana|aset|berapa|pensiun)\b/i.test(q)?'id':'en'},q,coachMessages,ctx,now);
          if(result.kind==='local'){state=result.state;verified=result.text;artifact=result.capitalArtifact??artifact;}
        }
        store.markCoachPending(threadId);
        try{
          const answer=await synthesizeLocal(verified,state,artifact);
          if(isActive())store.pushCoachMessageTo(threadId,{role:'coach',text:answer.text,source:answer.source,financeTask:state,...(artifact?{capitalArtifact:artifact}:{}),at:Date.now()});
        }finally{store.clearCoachPending(threadId);}
      }else store.pushCoachMessageTo(threadId, { role: 'coach', text: verified, source: 'rules', ...(state?{financeTask:state}:{}), ...(artifact?{capitalArtifact:artifact}:{}), at: Date.now() });
      return;
    }
    store.markCoachPending(threadId);
    const activeLlm = online && llmAllowed ? store.llmConfig : null;
    const requestEpoch = networkEpoch.current;
    const recordPresence = (state: 'verified' | 'failed') => {
      if (activeLlm && networkEpoch.current === requestEpoch && navigator.onLine !== false) {
        setPresence({ config: activeLlm, state, at: Date.now() });
      }
    };
    try {
      if (privateNekoAi) {
        setConsent(null);
        const ref = privateCurrent!.connection.ref!;
        const subject = accountId!;
        const recordPrivate = (state: 'verified' | 'failed', quota = false) => {
          if (networkEpoch.current === requestEpoch && navigator.onLine !== false) {
            setPrivatePresence({ subject, ref, model: selectedModel, state, quota, at: Date.now() });
          }
        };
        try {
          const answer = await nekoAiClient.chat(ref, selectedModel, q, true,priorHistory.length?{history:priorHistory,confirmed:true}:undefined,mayNeedMarketTool(q),route.kind==='cloud'&&route.hasActiveMarket);
          const active = activeVaultContext.current;
          if (!isActive() || active?.subject !== subject || !active.context) return;
          const toolRequested = answer.lookup !== undefined;
          const localReferenceClarification=!toolRequested&&route.kind==='cloud'&&route.hasActiveMarket&&!priorHistory.length;
          const semantic=toolRequested?resolveMarketReferenceLookup(answer.lookup,q,coachMessages,active.context.prefs.baseCurrency):null;
          const selectedMarket=semantic?.kind==='market'?semantic.plan:toolRequested?marketPlanFromLookup(answer.lookup,q,active.context.prefs.baseCurrency):null;
          const marketEvidence=selectedMarket?await marketTools.run(selectedMarket):null;
          if(!isActive()||activeVaultContext.current?.subject!==subject||!activeVaultContext.current?.context)return;
          const currentVault=activeVaultContext.current.context;
          const capital=selectedMarket?(capitalDeploymentRequest(q,coachMessages)??(semantic?.kind==='market'?capitalDeploymentRequest(semantic.state.anchorQuestion??''):null)):null;
          const budget=capital?deploymentMarketBudget(capital,currentVault):undefined;
          const reply = selectedMarket&&marketEvidence?composeMarketAnswer(null,selectedMarket,marketEvidence,budget)
            :semantic?.kind==='clarify'?semantic.message
            :semantic?.kind==='none'?'I could not safely identify a market question. Please specify the asset and what you want to check.'
            :toolRequested?answerVaultTool(answer.lookup,q,currentVault,Date.now())
            :typeof answer.reply==='string'?contextualCloudReply(route,answer.reply,!!priorHistory.length):null;
          if (!reply) throw new Error('Unsupported response');
          recordPrivate('verified');
          const marketSubject=selectedMarket?marketSubjectFromLookup(answer.lookup,q):undefined;
          const marketIntent=semantic?.kind==='market'?marketReferenceFromLookup(answer.lookup):undefined;
          store.pushCoachMessageTo(threadId,{role:'coach',text:toolRequested||localReferenceClarification?reply:attachCoachReadingIds(reply,publicFinanceReading(q).map(s=>s.id)),source:toolRequested||localReferenceClarification?'rules':'system',...(marketSubject?{marketSubject}:{}),...(marketIntent?{marketIntent}:{}),...(selectedMarket&&marketEvidence&&calculateOrderArtifact(selectedMarket,marketEvidence,budget)?{orderArtifact:calculateOrderArtifact(selectedMarket,marketEvidence,budget)!}:{}),...(!toolRequested&&!localReferenceClarification&&cloudPairRef?{cloudConversationRef:cloudPairRef}:{}),at:Date.now()});
        } catch (error) {
          if(error instanceof NekoAiProviderError && error.code==='connection_changed')window.dispatchEvent(new Event('neko-ai-config-changed'));
          recordPrivate('failed', error instanceof NekoAiQuotaError);
          throw error;
        }
        return;
      }
      if (expenseImage) {
        let reply: string;
        if (!activeLlm) {
          reply = !online
            ? 'You’re offline. Reconnect to read the screenshot, or use Log expense to enter it manually. Nothing was saved.'
            : 'To read a transaction screenshot in chat, connect a vision-capable AI provider in Settings. You can still scan a single receipt in Activity.';
        } else {
          try {
            const result = await extractImageExpenseBatch(activeLlm, expenseImage);
            recordPresence('verified');
            if (result.rows.length) setExpenseReview({ threadId, rows: result.rows });
            reply = result.rows.length
              ? `I found ${result.rows.length} expense${result.rows.length === 1 ? '' : 's'} to review. ${result.skipped ? `${result.skipped} other or unclear entries were skipped. ` : ''}Nothing has been saved yet.`
              : 'I couldn’t find a clear list of expenses. Try a closer crop of the transaction list, or split a long list into smaller screenshots.';
          } catch {
            recordPresence('failed');
            reply = 'I couldn’t read the expenses from that image. Try a clearer crop or check that your AI provider supports images. Nothing was saved.';
          }
        }
        store.pushCoachMessageTo(threadId, { role: 'coach', text: reply, source: 'system', at: Date.now() });
        return;
      }
      const ans = await coachAsk(
        q,
        ctx,
        activeLlm,
        coachMessages,
        img ? [img] : [],
        coachThinking,
      );
      store.pushCoachMessageTo(threadId, {
        role: 'coach',
        text: ans.text,
        source: ans.source,
        at: Date.now(),
      });
      if (ans.degraded) recordPresence('failed');
      else if (ans.source === 'llm') recordPresence('verified');
      if (ans.proposedAction) setPendingAction(ans.proposedAction);
    } catch (error) {
      recordPresence('failed');
      const quota = error instanceof NekoAiQuotaError;
      const id = /\b(?:saya|aku|kamu|berapa|tolong|cek|pengeluaran|keuangan|apakah)\b/i.test(q);
      store.pushCoachMessageTo(threadId, {
        role: 'coach',
        text: (quota ? (id ? 'Batas pemakaian AI cloud tercapai. Pertanyaan tentang vault yang didukung tetap bisa dijawab di perangkat.' : error.message)
          : error instanceof NekoAiProviderError ? error.message : 'I couldn’t answer just now. Try sending your message again in a moment.')+(route.kind==='cloud'&&route.hasActiveMarket&&route.clarification?'\n\n'+route.clarification:''),
        source: 'system',
        at: Date.now(),
      });
    } finally {
      store.clearCoachPending(threadId);
    }
  };

  const saveExpenseReview = () => {
    if (!expenseReview || !vault || activeCoachThread !== expenseReview.threadId || consumedReview.current === expenseReview) return;
    const chosen = payableImageExpenses(expenseReview.rows, vault.expenses);
    if (!chosen.length) return;
    const base = vault.prefs.baseCurrency;
    const table = live.fx;
    const rates = chosen.map(row => row.originalCurrency === base ? 1
      : table?.base === base && typeof table.rates[row.originalCurrency] === 'number'
        ? 1 / table.rates[row.originalCurrency] : NaN);
    if (rates.some(rate => !Number.isFinite(rate) || rate <= 0)) {
      toast('An exchange rate is unavailable. Nothing was saved. Deselect those rows or try again when rates are available.', 'err');
      return;
    }
    consumedReview.current = expenseReview;
    store.addExpenses(chosen.map((row, i) => {
      const { category } = categorizeByDictionary({ merchant: row.merchant, amount: row.originalAmount, currency: row.originalCurrency }, store.categories);
      return {
        ...row, fxRate: rates[i], category: category === 'Income' ? 'Other' : category,
        aiTier: 'dictionary', paymentMethod: 'other', source: 'ocr',
      };
    }));
    setExpenseReview(null);
    store.pushCoachMessageTo(expenseReview.threadId, { role: 'coach', text: `Saved ${chosen.length} expense${chosen.length === 1 ? '' : 's'}. You can see them in Activity.`, source: 'system', at: Date.now() });
  };

  const applyAction = () => {
    if (!pendingAction) return;
    const a = pendingAction;
    setPendingAction(null);
    try {
      const actionStore: import('../ai').ActionStore = {
        addAccount: store.addAccount,
        addHolding: store.addHolding,
        getAccounts: () => store.vault?.accounts ?? [],
        getHoldings: () => store.vault?.holdings ?? [],
        addExpense: store.addExpense,
        editExpense: store.editExpense,
        deleteExpense: store.deleteExpense,
        getExpenses: () => store.vault?.expenses ?? [],
        getCategories: () => store.vault?.categories ?? [],
        updateHolding: store.updateHolding,
        updateAccount: store.updateAccount,
      };
      const summary = applyAiAction(actionStore, a, live.fx ?? undefined);
      store.pushCoachMessageTo(activeCoachThread, {
        role: 'coach',
        text: `Done — ${summary}. It is live in your data; quotes fill in automatically.`,
        source: 'system',
        at: Date.now(),
      });
      toast('Action applied.', 'ok');
    } catch (e) {
      toast(`Could not apply the action: ${e instanceof Error ? e.message : String(e)}`, 'err');
    }
  };

  const dismissAction = () => {
    if (!pendingAction) return;
    store.pushCoachMessageTo(activeCoachThread, {
      role: 'coach',
      text: 'Understood — nothing was created. Tell me what to change and I will re-propose it.',
      source: 'system',
      at: Date.now(),
    });
    setPendingAction(null);
  };

  const copyMessage = async (id: string, text: string) => {
    try {
      const { text: answer, sources } = splitCoachReading(text);
      const reading = sources.length ? '\n\nFurther reading:\n' + sources.map(({title, url}) => title + ': ' + url).join('\n') : '';
      await navigator.clipboard?.writeText(answer + reading);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      toast('Clipboard unavailable', 'err');
    }
  };

  const providerConfigured = privateNekoAi
    ? Boolean(accountId && privateCurrent?.connection.ref && selectedModel)
    : hasLLM && llmAllowed;
  const currentPresence = privateNekoAi
    ? (providerConfigured && privatePresence && privatePresence.subject === accountId
      && privatePresence.ref === privateCurrent?.connection.ref && privatePresence.model === selectedModel
      ? privatePresence : null)
    : (providerConfigured && presence?.config === store.llmConfig ? presence : null);
  const status = resolveNekoPresence(online, providerConfigured, currentPresence, Date.now());
  const degraded = currentPresence?.state === 'failed';
  const quotaLimited = degraded && privateNekoAi && currentPresence === privatePresence && privatePresence?.quota === true;
  const aiOnline = status === 'live';
  const engineStatus = aiOnline ? 'AI Live' : status === 'offline' ? 'Offline' : status === 'ready' ? 'AI assistant' : 'Basic mode';
  const engineLabel = !online
    ? (privateNekoAi ? 'Offline · Supported vault lookups still work on this device' : 'Offline · On-device answers still available')
    : quotaLimited ? 'Cloud AI usage limit reached. On-device vault answers still work.'
    : degraded
      ? 'Last AI request failed. Send another message to try again.'
      : aiOnline
        ? 'AI replied in the last minute'
        : providerConfigured
          ? 'Send a message to start chatting with AI'
          : (privateNekoAi ? 'Cloud AI unavailable' : 'On-device answers');
  useEffect(() => { onPresenceChange?.(status); }, [onPresenceChange, status]);

  if (!vault) return null;

  const hasMessages = coachMessages.length > 0;
  const activeThread = coachThreads.find((t) => t.id === activeCoachThread);
  const rawName = (vault.prefs.displayName ?? '').trim();
  const greetingName = !rawName || rawName.toLowerCase() === 'there' ? 'there' : rawName;

  const confirmationCard = pendingAction ? (
    <div className="gem-action-card">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <strong style={{ fontSize: 13 }}>{actionTitle(pendingAction)}</strong>
        <span className="muted small">not applied yet</span>
      </div>
      <p className="muted small" style={{ margin: '0 0 8px' }}>
        {actionDetail(pendingAction, store.vault?.expenses ?? [], store.vault?.holdings ?? [])}
      </p>
      {pendingAction.action === 'create_portfolio' ||
      pendingAction.action === 'add_holdings' ||
      pendingAction.action === 'sync_holdings' ? (
        <div className="coach-action-list">
          {pendingAction.action !== 'create_portfolio' && (
            <div className="muted small" style={{ padding: '3px 0' }}>
              Account: {store.vault?.accounts.find((x) => x.id === pendingAction.accountId)?.platformName ?? pendingAction.accountId}
            </div>
          )}
          {(pendingAction.action === 'create_portfolio' || pendingAction.action === 'add_holdings') &&
            pendingAction.holdings.map((h) => (
              <div key={h.symbol} className="row" style={{ justifyContent: 'space-between', gap: 8, padding: '3px 0' }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{h.symbol}</span>
                <span className="muted small">
                  {h.units.toLocaleString()} @ {h.entryPrice > 0 ? h.entryPrice.toLocaleString() : 'n/a'} {h.currency}
                </span>
              </div>
            ))}
          {pendingAction.action === 'sync_holdings' && (
            <>
              {pendingAction.adds.map((h) => (
                <div key={'add-' + h.symbol} className="row" style={{ justifyContent: 'space-between', gap: 8, padding: '3px 0' }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{h.symbol}</span>
                  <span className="muted small">
                    {h.units.toLocaleString()} @ {h.entryPrice > 0 ? h.entryPrice.toLocaleString() : 'n/a'} {h.currency}
                  </span>
                </div>
              ))}
              {pendingAction.patches.map((p) => {
                const held = store.vault?.holdings.find((x) => x.id === p.targetId);
                const changes: string[] = [];
                if (p.patches.units !== undefined) changes.push(`units ${held?.units ?? '?'} → ${p.patches.units}`);
                if (p.patches.entryPrice !== undefined) {
                  changes.push(`entry ${held?.averageEntryPrice ?? '?'} → ${p.patches.entryPrice}`);
                }
                return (
                  <div key={'patch-' + p.targetId} className="row" style={{ justifyContent: 'space-between', gap: 8, padding: '3px 0' }}>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{held?.symbol ?? p.targetId}</span>
                    <span className="muted small">{changes.join(' · ')}</span>
                  </div>
                );
              })}
            </>
          )}
        </div>
      ) : null}
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <button className="btn sm" onClick={applyAction}>
          Apply to my portfolio
        </button>
        <button className="btn ghost sm" onClick={dismissAction}>
          Dismiss
        </button>
      </div>
    </div>
  ) : null;

  return (
    <div className={`gem-shell${sidebarOpen ? ' with-side' : ''}`}>
      <ThreadSidebar
        open={sidebarOpen}
        threads={coachThreads}
        activeId={activeCoachThread}
        engineLabel={engineLabel}
        onSelect={(id) => store.setActiveCoachThread(id)}
        onNew={() => store.addCoachThread()}
        onRename={(id, title) => store.renameCoachThread(id, title)}
        onDelete={(id) => store.deleteCoachThread(id)}
        onCloseMobile={() => {
          if (compact || (typeof window !== 'undefined' && window.innerWidth < 900)) {
            setSidebarOpen(false);
          }
        }}
        toast={toast}
      />

      <div className="gem-main">
        {/* Keep optional controls in the top grid row; never displace the feed. */}
        <div className="gem-top">
        {/* Top bar inside chat canvas */}
        <header className="gem-head">
          <div className="gem-head-left">
            <button
              type="button"
              className="gem-icon-btn"
              onClick={() => setSidebarOpen((o) => !o)}
              aria-label={sidebarOpen ? 'Hide chat history' : 'Show chat history'}
              title="Chats"
            >
              <ISidebar size={17} />
            </button>
            <div className="gem-brand">
              <span className="gem-brand-name">{compact ? "Neko" : "NekoPocket Agent"}</span>
              {activeThread?.title && activeThread.title !== 'New chat' && (
                <span className="gem-brand-thread">· {activeThread.title}</span>
              )}
            </div>
          </div>

          <div className="gem-head-right">
            {privateNekoAi && !usingAdminModel ? <select aria-label="Chat model" style={{maxWidth:'min(30vw, 12rem)'}} disabled={!privateCurrent?.models.length}
              value={privateCurrent?.models.includes(privateModel)?privateModel:''} onChange={e=>setPrivateModel(e.target.value)}>
              {!privateCurrent?.models.length && <option value="">AI unavailable</option>}
              {privateCurrent?.models.map(id=><option key={id} value={id}>{id}</option>)}
            </select> : (
            <span data-agent-status data-ai-online={aiOnline || undefined} role="status" className="chip sm" title={engineLabel}>
              {aiOnline && <span className="agent-ai-dot" aria-hidden="true" />}
              {engineStatus}
            </span>
            )}
            <button
              type="button"
              className="gem-icon-btn"
              onClick={() => store.addCoachThread()}
              aria-label="New chat"
              title="New chat"
            >
              <IPlus size={17} />
            </button>
          </div>
        </header>
        <div className="gem-privacy-controls">
        {privateNekoAi && !naturalAllowed && !usingAdminModel && privateCurrent?.connection.provider && privateCurrent.models.length>0 && (attach || (hybridNekoAgent&&hybridEligible(routeCoachMarket(draft,coachMessages,ctx?.prefs.baseCurrency??'MYR',null),findActiveOrderArtifact(coachMessages),draft)&&!localVaultIntent(draft,coachMessages)) || (resolveMarketDecision(draft,coachMessages,ctx?.prefs.baseCurrency).kind==='none' && !localVaultIntent(draft,coachMessages) && !resolveSpendFollowup(draft, coachMessages) && !financeInsightIntent(draft) && !answerInvestorCouncil(draft) && !answerCoachMemory(draft,coachThreads,activeCoachThread,Date.now()) && !resolvePreviousCapitalContext(draft,coachThreads,activeCoachThread,coachMessages,Date.now()))) &&
          <label className="gem-consent gem-provider-consent">
            <input type="checkbox" disabled={!draft.trim()} checked={!!accountId && consent?.subject===accountId && consent.ref===privateCurrent.connection.ref && consent?.model===privateModel && consent?.text===draft.trim()} onChange={e=>setConsent(e.target.checked && accountId && privateCurrent.connection.ref?{subject:accountId,ref:privateCurrent.connection.ref,model:privateModel,text:draft.trim()}:null)} />
            <span>Send my next typed message to {providerLabel[privateCurrent.connection.provider]}. {hybridNekoAgent?'A limited task descriptor and public market evidence may be used; no vault balances, private history or attachments are included.':'No vault data or attachments are included.'}</span>
          </label>}

        {privateNekoAi && !naturalAllowed && !attach && !!draft.trim() && shareableHistory.length>0 && resolveMarketDecision(draft,coachMessages,ctx?.prefs.baseCurrency).kind==='none' && !localVaultIntent(draft,coachMessages) && !financeInsightIntent(draft) && !answerInvestorCouncil(draft) && !answerCoachMemory(draft,coachThreads,activeCoachThread,Date.now()) && !resolvePreviousCapitalContext(draft,coachThreads,activeCoachThread,coachMessages,Date.now()) && !resolveSpendFollowup(draft,coachMessages) && (
          <details className="gem-cloud-history">
            <summary>Previous cloud messages (optional)</summary>
            <div className="gem-cloud-history-content">
              <p className="gem-cloud-history-note">Only previously shared messages in this chat. Private vault answers are excluded.</p>
              <div className="gem-cloud-history-preview" tabIndex={0} aria-label="Cloud messages available to include" role="region">
                {shareableHistory.map((m,i)=><div className="gem-cloud-history-turn" key={i}>
                  <strong>{m.role==='user'?'You':'Neko'}</strong>
                  {m.role==='assistant'?<Markdown text={m.text} className="md" />:<p>{m.text}</p>}
                </div>)}
              </div>
              <label className="gem-consent"><input type="checkbox" checked={historyApproved} onChange={e=>setHistoryConsent(e.target.checked&&accountId?{subject:accountId,scope:cloudScope,thread:activeCoachThread,fingerprint:historyFingerprint,text:draft.trim()}:null)} /><span>Include these turns with this message.</span></label>
            </div>
          </details>
        )}
        </div>
        </div>
        {/* Scrollable message canvas (wrap anchors the scroll FAB) */}
        <div className="gem-scroll-wrap">
        <div className="gem-scroll" ref={scrollRef} onScroll={onFeedScroll}
          role={compact ? 'region' : undefined} aria-label={compact ? 'Chat messages' : undefined}
          tabIndex={compact ? 0 : undefined}>
          <div className="gem-col">
            {!hasMessages ? (
              <div className="gem-welcome">
                <div className="gem-spark-ring" aria-hidden="true">
                  <ISparkle size={24} />
                </div>
                <h1 className="gem-hello">Hello, {greetingName}</h1>
                <p className="gem-sub">
                  {privateNekoAi ? 'Ask a general money question. Your selected AI only sees the message you choose to share.' : compact ? 'I’m Neko, your AI assistant. Ask about your money, log an expense, or attach a receipt.' : 'How can I help with your portfolio, spending, or runway today?'}
                </p>

                {vault && <ValuationDetails valuation={live.valuation} currency={vault.prefs.baseCurrency} />}
                <div className="gem-suggestions">
                  {(privateNekoAi ? [
                    { title: 'Build a simple budget', prompt: 'How do I start a monthly budget?', tag: 'BUDGET' },
                    { title: 'Understand emergency savings', prompt: 'What is an emergency fund and how do I decide how much to save?', tag: 'SAVINGS' },
                  ] : SUGGESTIONS).map((s) => (
                    <button
                      key={s.prompt}
                      type="button"
                      className="gem-sug-card"
                      onClick={() => { if (privateNekoAi) { setDraft(s.prompt); textareaRef.current?.focus(); } else { void send(s.prompt); } }}
                    >
                      <span className="gem-sug-tag">{s.tag}</span>
                      <span className="gem-sug-title">{s.title}</span>
                      <span className="gem-sug-prompt">{s.prompt}</span>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="gem-extra-chip"
                  onClick={() => { if (privateNekoAi) { setDraft(EXTRA_PROMPT); textareaRef.current?.focus(); } else { void send(EXTRA_PROMPT); } }}
                >
                  <ISparkle size={13} />
                  <span>{EXTRA_PROMPT}</span>
                </button>
              </div>
            ) : (
              <div className="gem-feed">
                {coachMessages.map((m) =>
                  m.role === 'user' ? (
                    <div key={m.id} className="gem-turn-user">
                      <div className="gem-user-bubble">
                        {m.image ? <img className="coach-msg-img" src={m.image} alt="Attached" /> : null}
                        {m.text ? <div>{m.text}</div> : null}
                      </div>
                    </div>
                  ) : (
                    <div key={m.id} className="gem-turn-ai">
                      <div className="gem-ai-body gem-ai-bubble">
                        {m.image ? <img className="coach-msg-img" src={m.image} alt="Attached" /> : null}
                        {(() => {
                          const { text, sources } = splitCoachReading(m.text ?? '');
                          const { answer } = splitThinking(text);
                          return answer ? (
                            <div className="gem-ai-prose">
                              <Markdown text={answer} className="md" continueOrderedLists />
                              {sources.length > 0 && (
                                <details className="gem-reading">
                                  <summary>{/\b(aku|saya|kamu|tolong|pengeluaran|belanja|mulai)\b/i.test(answer) ? 'Referensi' : 'Further reading'}</summary>
                                  <ul>{sources.map(({id, title, url}) => (
                                    <li key={id}><a href={url} target="_blank" rel="noopener noreferrer">{title}</a></li>
                                  ))}</ul>
                                </details>
                              )}
                            </div>
                          ) : null;
                        })()}
                        <div className="gem-ai-foot">
                          {m.text && (
                            <button
                              type="button"
                              className="gem-copy-btn"
                              onClick={() => void copyMessage(m.id, m.text)}
                              aria-label={copiedId === m.id ? 'Copied' : 'Copy response'}
                            >
                              {copiedId === m.id ? <ICheck size={15} /> : <ICopy size={15} />}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ),
                )}

                {pending && (
                  <div className="gem-turn-ai">
                    <div className="gem-ai-body gem-ai-bubble">
                      <div className="gem-thinking" role="status" aria-label="Neko is replying">
                        <span className="gem-dots" aria-hidden="true">
                          <i /><i /><i />
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
            {expenseReview?.threadId === activeCoachThread && (
              <ExpenseImageReview rows={expenseReview.rows} existing={vault?.expenses ?? []}
                onChange={rows => setExpenseReview({ threadId: expenseReview.threadId, rows })}
                onDiscard={() => setExpenseReview(null)} onSave={saveExpenseReview} />
            )}
            {compact && confirmationCard}
          </div>
        </div>
        {hasMessages && showScrollFab && (
          <button
            type="button"
            className="gem-scroll-fab"
            aria-label="Scroll to bottom"
            onClick={scrollFeedToBottom}
          >
            <IArrowDown size={16} />
          </button>
        )}
        </div>

        {/* Pending Action Confirm Card + Floating Gemini Composer */}
        <div className="gem-bottom">
          <div className="gem-col">
            {!compact && confirmationCard}

            <form
              className="gem-form"
              onSubmit={(e) => { e.preventDefault(); void send(draft); }}
            >
              {attach && (
                <div className="coach-attach-strip">
                  <img className="coach-attach-thumb" src={attach} alt="Attachment preview" />
                  <button
                    type="button"
                    className="btn ghost sm"
                    aria-label="Remove attachment"
                    onClick={() => setAttach(null)}
                  >
                    <IClose size={14} />
                  </button>
                </div>
              )}

              <div className="gem-input-bar">
                <div className="gem-textarea-row">
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    className="gem-textarea"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void send(draft);
                      }
                    }}
                    placeholder={compact ? "Message Neko…" : "Ask NekoPocket Agent…"}
                    aria-label="Ask the coach"
                    disabled={pending}
                  />
                </div>
                <div className="gem-input-bar-actions">
                  <input
                    ref={fileRef}
                    type="file"
                    accept={PHOTO_ATTACHMENT_ACCEPT}
                    hidden
                    onChange={(e) => {
                      void pickImage(e.target.files?.[0] ?? null);
                      e.target.value = '';
                    }}
                  />

                  <button
                    type="button"
                    className="gem-tool-btn"
                    aria-label="Attach image"
                    title={privateNekoAi ? "Scan receipts in Activity" : "Attach receipt or screenshot"}
                    onClick={() => privateNekoAi ? toast('Use Scan receipt or Log expense to save a receipt. Images are not sent to your selected AI.', 'err') : fileRef.current?.click()}
                    disabled={pending}
                  >
                    <IImage size={16} />
                  </button>

                  <button
                    className="gem-send-btn"
                    type="submit"
                    aria-label="Send message"
                    disabled={pending || (!draft.trim() && !attach)}
                  >
                    <IArrowUp size={17} />
                  </button>
                </div>
              </div>
            </form>

            {naturalReady&&(naturalDecision===null||showNaturalPrivacy)&&(
              <section className="gem-natural-privacy" aria-label="Natural AI privacy">
                <p><strong>Personalized AI</strong> · Send relevant financial summaries and your messages to your configured AI across chats on this account? Raw vault records stay encrypted. Change anytime.</p>
                <div className="gem-natural-privacy-actions">
                  <button type="button" className="gem-natural-allow" aria-label="Allow personalized AI" onClick={()=>chooseNatural('allow')}>Enable for my chats</button>
                  <button type="button" aria-label="Keep financial summaries private" onClick={()=>chooseNatural('private')}>Keep private</button>
                </div>
              </section>
            )}
            {(!online || degraded) && <p className="gem-disclaimer">{engineLabel}</p>}
            <p className="gem-disclaimer">
              {naturalAllowed?'Natural AI · Personalized summaries shared with your AI provider.':privateNekoAi ? (usingAdminModel
                ? (hybridNekoAgent?'Private vault answers stay on this device. Cloud AI receives the current typed message, a limited task descriptor and relevant public market evidence; earlier cloud turns require your consent.':'Private vault answers stay on this device. Cloud AI receives the typed message and only previously shared cloud turns you explicitly include.')
                : (hybridNekoAgent?'Your selected AI receives the approved message, public market evidence and tool status. Private vault values and order artifacts stay on-device.':'Only the message and previous cloud turns you explicitly approve are sent to your selected AI. Verify figures before acting.')) : 'NekoPocket Agent reads only your encrypted vault. Transactions matched to your question are sent to the AI provider you configured. Verify key figures before acting.'}
              {naturalReady&&<>{' '}<button type="button" className="gem-natural-privacy-link" aria-label="AI privacy settings" aria-expanded={showNaturalPrivacy} onClick={()=>setShowNaturalPrivacy(v=>!v)}>AI privacy</button></>}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
