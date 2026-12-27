'use client';

import { Fragment, useRef, useEffect, useState, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useConversation, useSendMessage, useResponderStatus, useResponderControl, useRefineReply, type RefineStyle } from '@/hooks/useMessages';
import { useAutoGrowTextarea, useEnterToSend } from '@/hooks/useComposerField';
import { Spinner, Button, LinkButton, MetaSep, Notice, ReplyComposer, SegmentButton, Segmented, Thumb, UiIcon, useToast } from '@/components/ui';
import { isAutoSentText } from '@/lib/messaging/auto-sent';
import { ChatAdMenu } from './ChatAdMenu';
import { readBlocked } from '@/lib/messaging/blocked';
import { useVncLogin } from '@/hooks/useVncLogin';
import { MessagesBlockedNotice } from './MessagesBlockedNotice';
import { adImageUrl } from '@/lib/messaging/ad-image-url';
import { formatDayMonthTime, formatDayMonthYear } from '@/lib/format-date';
import { formatEuroCents } from '@/lib/format-number';
import type { Message } from '@/types/message';
import styles from './Messages.module.scss';
import fieldStyles from '@/components/ui/ReplyComposer/ReplyComposer.module.scss';

interface ChatViewProps {
  conversationId: string;
  onBack?: () => void;
}

function formatDayLabel(dateStr: string): string {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(dateStr).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return 'Heute';
  if (days === 1) return 'Gestern';
  return formatDayMonthYear(dateStr);
}

function PendingReplyBanner({ conversationId }: { conversationId: string }) {
  const { data: responder } = useResponderStatus();
  const control = useResponderControl();
  const refine = useRefineReply();
  // Own edits per suggestion tab (0 = main, 1 = alternative) and an undo stack for AI rewrites.
  const [active, setActive] = useState<0 | 1>(0);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [undoStack, setUndoStack] = useState<Array<{ tab: 0 | 1; text: string }>>([]);
  const [refineError, setRefineError] = useState<string | null>(null);

  const pending = responder?.pendingReplies?.find(
    p => p.conversationId === conversationId && (p.status === 'pending' || p.status === 'sending'),
  );

  if (!pending) return null;
  const isSending = pending.status === 'sending';

  const isEscalated = pending.suggestedReply.startsWith('[ESKALIERT]');
  const suggestions = [isEscalated ? '' : pending.suggestedReply, pending.alternativeReply ?? ''];
  const hasAlternative = !isEscalated && !!pending.alternativeReply;
  const tab = hasAlternative ? active : 0;
  const displayReply = edits[tab] ?? suggestions[tab];
  const busy = control.isPending || refine.isPending || isSending;

  const runRefine = (style: RefineStyle) => {
    const text = displayReply.trim();
    if (!text || busy) return;
    setRefineError(null);
    refine.mutate(
      { conversationId, text, style },
      {
        onSuccess: (res) => {
          setUndoStack(prev => [...prev, { tab, text: displayReply }]);
          setEdits(prev => ({ ...prev, [tab]: res.reply }));
        },
        onError: (err) => setRefineError(err instanceof Error ? err.message : 'KI-Überarbeitung fehlgeschlagen'),
      },
    );
  };

  const undo = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setUndoStack(prev => prev.slice(0, -1));
    setEdits(prev => ({ ...prev, [last.tab]: last.text }));
    setActive(last.tab);
  };

  return (
    <div className={styles.pendingBannerWrap}>
      <ReplyComposer
        header={(
          <>
            <UiIcon name="infoPath" />
            <span>{isEscalated ? 'Eskaliert — Bitte manuell prüfen' : 'KI-Antwortvorschlag'}</span>
            {hasAlternative && (
              <Segmented label="Antwortvorschläge" size="sm">
                {([0, 1] as const).map(i => (
                  <SegmentButton key={i} size="sm" active={tab === i} onClick={() => setActive(i)}>
                    {i === 0 ? 'Vorschlag 1' : 'Vorschlag 2 (kürzer)'}
                  </SegmentButton>
                ))}
              </Segmented>
            )}
          </>
        )}
        field={(
          <>
            <textarea
              className={fieldStyles.field}
              value={displayReply}
              onChange={(e) => setEdits(prev => ({ ...prev, [tab]: e.target.value }))}
              rows={4}
              placeholder={isEscalated ? 'Eigene Antwort schreiben und von der KI verbessern lassen...' : ''}
            />
            {refineError && <div className={styles.pendingError}>{refineError}</div>}
          </>
        )}
        actions={(
          <>
            <Button
              variant="primary"
              size="sm"
              disabled={!displayReply.trim() || busy}
              loading={control.isPending || isSending}
              onClick={() => control.mutate({ action: 'approve', conversationId, editedMessage: displayReply.trim() })}
            >
              Senden
            </Button>
            <Button variant="secondary" size="sm" disabled={!displayReply.trim() || busy} loading={refine.isPending} onClick={() => runRefine('improve')}>
              Mit KI verbessern
            </Button>
            <Button variant="ghost" size="sm" disabled={!displayReply.trim() || busy} onClick={() => runRefine('shorter')}>
              Kürzer
            </Button>
            <Button variant="ghost" size="sm" disabled={!displayReply.trim() || busy} onClick={() => runRefine('friendlier')}>
              Freundlicher
            </Button>
            {undoStack.length > 0 && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={undo}>
                Rückgängig
              </Button>
            )}
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => control.mutate({ action: 'reject', conversationId })}>
              Verwerfen
            </Button>
          </>
        )}
      />
    </div>
  );
}

/** Per-conversation auto-reply limit: banner once reached, note while lifted. Auto mode only. */
function ConversationLimitBanner({ conversationId, limitInfo }: {
  conversationId: string;
  limitInfo?: { streak: number; unlimited: boolean };
}) {
  const { data: responder } = useResponderStatus();
  const { toast } = useToast();
  const control = useResponderControl();
  const queryClient = useQueryClient();
  const limit = responder?.protection.maxRepliesPerConversation ?? null;
  if (responder?.mode !== 'auto' || limit === null || !limitInfo) return null;

  const setUnlimited = (unlimited: boolean) => control.mutate(
    { action: 'set_unlimited', conversationId, unlimited },
    {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ['conversation', conversationId] }),
      onError: (err) => toast('error', (err as Error).message || 'Limit konnte nicht geändert werden'),
    },
  );

  if (limitInfo.unlimited) {
    return (
      <div className={styles.limitNote}>
        Limit aufgehoben — die KI antwortet in dieser Unterhaltung ohne Obergrenze.{' '}
        <LinkButton disabled={control.isPending} onClick={() => setUnlimited(false)}>
          Limit wieder aktivieren
        </LinkButton>
      </div>
    );
  }

  const heldBack = responder.pendingReplies.some((p) => p.conversationId === conversationId && p.limitReason === 'conversation');
  if (limitInfo.streak < limit && !heldBack) return null;

  return (
    <div className={styles.limitBanner}>
      <Notice
        tone="warning"
        compact
        title="Limit für diese Unterhaltung erreicht"
        actions={(
          <Button variant="secondary" size="sm" loading={control.isPending} disabled={control.isPending} onClick={() => setUnlimited(true)}>
            Limit aufheben (unbegrenzt)
          </Button>
        )}
      >
        {`Die KI hat hier ${limitInfo.streak} von ${limit} Antworten in Folge gesendet. Die nächste Antwort wartet als Vorschlag — bei längeren Gesprächen kannst du das Limit aufheben.`}
      </Notice>
    </div>
  );
}

function MessageBubble({ message, isAiSent }: { message: Message; isAiSent?: boolean }) {
  if (message.type === 'INTERACTION_RATING') {
    return (
      <div className={styles.systemMessage}>
        <span>Bewertung {message.alreadyGiven ? 'abgegeben' : 'angefragt'}</span>
      </div>
    );
  }

  const isOutbound = message.boundness === 'OUTBOUND';
  const bubbleClass = isAiSent ? styles.bubbleAi : isOutbound ? styles.bubbleOut : styles.bubbleIn;

  return (
    <div className={`${styles.bubble} ${bubbleClass}`}>
      <div className={styles.bubbleText}>{message.textShort}</div>
      <span className={styles.bubbleTime}>
        {isAiSent && (
          <UiIcon name="lightbulb" size="2xs" className={styles.bubbleIcon} />
        )}
        {formatDayMonthTime(message.receivedDate)}
      </span>
    </div>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <span className={styles.chatBack}>
      <Button variant="ghost" size="iconSm" onClick={onBack} title="Zurück" aria-label="Zurück">
        <UiIcon name="chevronLeft" size="lg" />
      </Button>
    </span>
  );
}

export function ChatView({ conversationId, onBack }: ChatViewProps) {
  const queryClient = useQueryClient();
  const { data: conv, isLoading, error, refetch, isRefetching } = useConversation(conversationId);
  const { stop: stopLoginWindow } = useVncLogin();
  const blocked = readBlocked(error);
  const sendMessage = useSendMessage();
  const [draft, setDraft] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // When conversation fetch fails (e.g. session expired), re-check messaging status; a block is no login problem
  useEffect(() => {
    if (error && !blocked) {
      queryClient.invalidateQueries({ queryKey: ['messaging-status'] });
    }
  }, [error, blocked, queryClient]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conv?.messages?.length]);

  // Auto-resize textarea
  const { adjust: handleInput, reset: resetTextarea } = useAutoGrowTextarea(120, textareaRef);

  const handleSend = useCallback(() => {
    if (!draft.trim() || sendMessage.isPending) return;
    const message = draft.trim();
    setDraft('');
    resetTextarea();
    sendMessage.mutate(
      { conversationId, message },
      { onError: () => setDraft(message) },
    );
  }, [draft, conversationId, sendMessage, resetTextarea]);

  const handleKeyDown = useEnterToSend(handleSend);

  if (blocked && !conv) {
    return (
      <div className={styles.chat}>
        {onBack && (
          <div className={styles.chatHeader}>
            <BackButton onBack={onBack} />
          </div>
        )}
        <MessagesBlockedNotice
          blocked={blocked}
          detail={(error as Error).message}
          onRetry={() => { void refetch(); }}
          retrying={isRefetching}
          onCloseLoginWindow={stopLoginWindow}
          variant="page"
        />
      </div>
    );
  }

  if (isLoading || !conv) {
    return (
      <div className={styles.chatLoading}>
        <Spinner size="md" />
      </div>
    );
  }

  const contactName = conv.role === 'Seller' ? conv.buyerName : conv.sellerName;
  const messages = conv.messages?.filter(m => m.textShort || m.type === 'INTERACTION_RATING') ?? [];
  const aiTexts = conv.aiSentTexts ?? [];
  const isAiMessage = (text: string) => isAutoSentText(text, aiTexts);

  return (
    <div className={styles.chat}>
      {/* Chat header */}
      <div className={styles.chatHeader}>
        {onBack && <BackButton onBack={onBack} />}
        <Thumb
          variant="header"
          src={conv.adImage ? adImageUrl(conv.adImage, 'large') : null}
          alt={conv.adTitle ?? ''}
          deleted={conv.adStatus === 'DELETED'}
          failSafe
        />
        <div className={styles.chatHeaderInfo}>
          <h3 className={styles.chatHeaderName}>{contactName}</h3>
          <span className={styles.chatHeaderAd}>
            {conv.adStatus === 'DELETED' && <span className="srOnly">Anzeige gelöscht: </span>}
            {conv.adTitle}
            {conv.adPriceInEuroCent > 0 && (
              <>
                <MetaSep />
                <span className={styles.chatHeaderPrice}>
                  {formatEuroCents(conv.adPriceInEuroCent)}
                  {conv.adPriceType === 'NEGOTIABLE' && ' VB'}
                  {conv.adPriceType === 'GIVE_AWAY' && ' Gratis'}
                </span>
              </>
            )}
            {conv.userActionRequired && <><MetaSep /><span className={styles.chatHeaderAction}>Aktion nötig</span></>}
          </span>
        </div>
        <div className={styles.chatHeaderActions}>
          <ChatAdMenu adId={conv.adId} />
        </div>
      </div>

      {/* Messages */}
      <div className={styles.chatMessages}>
        {messages.map((msg, i) => (
          <Fragment key={msg.messageId}>
            {(i === 0 || new Date(messages[i - 1].receivedDate).toDateString() !== new Date(msg.receivedDate).toDateString()) && (
              <div className={styles.dayDivider}><span className={styles.dayDividerLabel}>{formatDayLabel(msg.receivedDate)}</span></div>
            )}
            <MessageBubble
              message={msg}
              isAiSent={msg.boundness === 'OUTBOUND' && isAiMessage(msg.textShort)}
            />
          </Fragment>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* AI Pending Reply (with the per-conversation limit above it) */}
      <ConversationLimitBanner conversationId={conversationId} limitInfo={conv.autoReplyLimit} />
      <PendingReplyBanner key={conversationId} conversationId={conversationId} />

      {/* Input */}
      {conv.adStatus !== 'DELETED' && (
        <div className={styles.chatInput}>
          <div className={styles.composer}>
            <textarea
              ref={textareaRef}
              className={styles.chatTextarea}
              value={draft}
              onChange={(e) => { setDraft(e.target.value); handleInput(); }}
              onKeyDown={handleKeyDown}
              placeholder="Nachricht schreiben..."
              rows={1}
            />
            <div className={styles.composerActions}>
              <Button
                variant="primary"
                size="sm"
                onClick={handleSend}
                disabled={!draft.trim() || sendMessage.isPending}
                aria-label="Senden"
              >
                {sendMessage.isPending ? '…' : (
                  <UiIcon name="sendFeather" />
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
