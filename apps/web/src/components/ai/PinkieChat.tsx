"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQueries } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { MessageCircle, X } from "lucide-react";
import {
  ASSISTANT_INTRODUCTION,
  ASSISTANT_NAME,
  aiFailureMessage,
  type ChatAction,
  type ChatTurn,
} from "@gettitonline/shared";
import { Header } from "@/components/common/Header";
import { Button } from "@/components/ui/button";
import { useAiActions, type WebAiActions } from "@/hooks/useAiActions";
import { useAiConsentGate } from "@/hooks/useAiConsentGate";
import { browserStore, decideAiConsent, watchConsent } from "@/hooks/aiConsentGate";
import { destination, history, messageLength, pageContext, suggestions } from "./chat";

type Turn = ChatTurn & { actions?: ChatAction[] };
const off = `${ASSISTANT_NAME} is off until you allow Gettitonline to send AI requests to OpenAI via our backend.`;

export function PinkieChat({ children }: { children: ReactNode }) {
  const ai = useAiActions();
  return (
    <Session key={ai.subject} ai={ai}>
      {children}
    </Session>
  );
}

function Session({ ai, children }: { ai: WebAiActions; children: ReactNode }) {
  const router = useRouter();
  const context = pageContext(usePathname());
  const { runWithConsent, consentDialog } = useAiConsentGate(ai.subject);
  const [shown, setShown] = useState(false);
  const open = shown && !!context;
  if (shown && !context) setShown(false);

  // Share the detail page subscription. useQueries returns validation failures as values.
  const productId = open ? context.productId : undefined;
  const queries = useMemo(() => {
    const requests: Parameters<typeof useQueries>[0] = {};
    if (productId) requests.product = { query: api.products.getProduct, args: { productId } };
    return requests;
  }, [productId]);
  const { product } = useQueries(queries);

  // A full-screen panel has a same-URL entry. Back closes it, Forward restores it.
  useEffect(() => {
    const restore = () => setShown(window.history.state?.pinkie === true);
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  useLayoutEffect(() => {
    if (!open || !window.matchMedia) return;
    const small = window.matchMedia("(width < 80rem)");
    const remember = () => {
      if (small.matches && !window.history.state?.pinkie) {
        window.history.pushState({ pinkie: true }, "");
      }
    };
    remember();
    small.addEventListener("change", remember);
    return () => small.removeEventListener("change", remember);
  }, [open]);

  function close(url?: string) {
    setShown(false);
    if (window.history?.state?.pinkie) {
      if (url && url !== window.location.pathname + window.location.search) router.replace(url);
      else window.history.back();
    } else if (url) router.push(url);
  }

  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState("");
  const locked = useRef(false);
  const generation = useRef(0);
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  useLayoutEffect(() => {
    if (open) input.current?.focus();
    else if (wasOpen.current) launcher.current?.focus();
    wasOpen.current = open;
  }, [open]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [open, turns, sending, notice]);
  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // A withdrawal clears completed exchanges, invalidates pending replies and leaves the unsent draft editable.
  useEffect(() => {
    if (!turns.length && !sending) return;
    const refresh = async () => {
      if ((await decideAiConsent(browserStore, ai.subject, "dispute")) !== "allowed" && ai.isCurrent()) {
        generation.current++;
        setTurns([]);
        setSending("");
        setNotice(off + " Chat cleared. Your draft stays here.");
      }
    };
    const stop = watchConsent(refresh);
    void refresh();
    return stop;
  }, [ai, turns, sending]);

  function finish() {
    locked.current = false;
    setBusy(false);
    setSending("");
  }

  function send() {
    const message = draft.trim();
    if (!context || locked.current || offline || !message || message.length > messageLength) return;
    locked.current = true;
    setBusy(true);
    setNotice(null);
    const start = generation.current;
    // The general disclosure is stored under "dispute". Narrow photo/listing grants never admit chat.
    let started = false;
    void runWithConsent(
      "dispute",
      async () => {
        if (started) return;
        started = true;
        try {
          if (!ai.isCurrent() || start !== generation.current) return;
          setSending(message);
          const result = await ai.chat({
            currentScreen: context.currentScreen,
            ...(productId && product?._id === productId ? { productId } : {}),
            message,
            conversationHistory: history(turns),
          });
          if (ai.isCurrent() && start === generation.current) {
            setTurns([
              ...turns,
              { role: "user", content: message },
              { role: "assistant", content: result.reply, actions: result.actions },
            ]);
            setDraft("");
          }
        } catch (error) {
          if (ai.isCurrent() && start === generation.current) setNotice(aiFailureMessage(error));
        } finally {
          if (ai.isCurrent()) finish();
        }
      },
      () => {
        setNotice(off);
        finish();
      },
    );
  }

  return (
    <>
      <div
        className={open ? "flex min-h-screen flex-col max-xl:invisible xl:mr-96" : "flex min-h-screen flex-col"}
      >
        <Header>
          {context && (
            <Button
              ref={launcher}
              variant="ghost"
              aria-expanded={open}
              aria-label={ASSISTANT_NAME}
              className="size-9 text-primary xl:w-auto motion-reduce:transition-none"
              onClick={() => (open ? close() : setShown(true))}
            >
              <MessageCircle />
              <span className="hidden xl:inline">{ASSISTANT_NAME}</span>
            </Button>
          )}
        </Header>
        {children}
      </div>
      {open && (
        <aside
          aria-label={ASSISTANT_NAME}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !e.nativeEvent.isComposing) close();
          }}
          className="fixed inset-y-0 right-0 z-40 flex h-dvh w-full flex-col border-l bg-background text-foreground shadow-lg xl:w-96"
        >
          <div className="flex min-h-16 items-center gap-2 border-b px-4">
            <MessageCircle className="size-5 text-primary" />
            <h2 className="mr-auto font-semibold">{ASSISTANT_NAME}</h2>
            <Button
              disabled={busy}
              variant="ghost"
              size="sm"
              onClick={() => {
                setTurns([]);
                setDraft("");
                setNotice(null);
                input.current?.focus();
              }}
            >
              Clear chat
            </Button>
            <Button aria-label="Close chat" size="icon" variant="ghost" onClick={() => close()}>
              <X />
            </Button>
          </div>
          <div
            ref={log}
            className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-sm [overflow-wrap:anywhere]"
          >
            <p className="leading-relaxed">{ASSISTANT_INTRODUCTION}</p>
            <div role="log" aria-live="polite" className="space-y-3">
              {turns.map((turn, index) => (
                <div
                  key={index}
                  className={
                    turn.role === "user"
                      ? "ml-8 rounded-xl bg-primary p-3 text-primary-foreground"
                      : "mr-4 rounded-xl bg-muted p-3"
                  }
                >
                  <p className="whitespace-pre-wrap">{turn.content}</p>
                  {turn.actions?.map((action, i) => {
                    const url = destination(action);
                    return (
                      url && (
                        <Button
                          key={i}
                          variant="outline"
                          className="mt-2 h-auto w-full whitespace-normal"
                          onClick={() => close(url)}
                        >
                          {action.label}
                        </Button>
                      )
                    );
                  })}
                </div>
              ))}
            </div>
            {sending && <p className="whitespace-pre-wrap text-right">{sending}</p>}
            <p role="status">{sending ? `${ASSISTANT_NAME} is typing…` : notice}</p>
          </div>
          <div className="space-y-3 border-t p-4">
            <div className="grid grid-cols-2 gap-2">
              {suggestions(context.currentScreen).map((prompt) => (
                <Button
                  key={prompt}
                  size="sm"
                  variant="secondary"
                  className="h-auto min-h-8 whitespace-normal px-1 text-xs"
                  disabled={busy}
                  onClick={() => {
                    setDraft(prompt);
                    input.current?.focus();
                  }}
                >
                  {prompt}
                </Button>
              ))}
            </div>
            {offline && (
              <p role="status" className="text-sm">
                Offline. Reconnect to send.
              </p>
            )}
            <textarea
              ref={input}
              aria-label="Message Pinkie"
              placeholder="Ask Pinkie…"
              rows={2}
              className="w-full resize-none rounded-lg border bg-background p-2"
              maxLength={messageLength}
              value={sending ? "" : draft}
              readOnly={busy}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {sending ? 0 : draft.length}/{messageLength}
              </span>
              <Button disabled={busy || offline || !draft.trim()} onClick={send}>
                Send
              </Button>
            </div>
          </div>
        </aside>
      )}
      {consentDialog}
    </>
  );
}
