"use client";

import { KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  ChevronRight,
  CircleAlert,
  Leaf,
  LoaderCircle,
  MapPin,
  MessageSquareText,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sprout,
  UserRound,
} from "lucide-react";
import { AuthScreen } from "@/components/auth-screen";
import { clientApi, ClientApiError, inr } from "@/components/client-utils";
import { Logo } from "@/components/logo";
import { CartPanel } from "@/components/cart-panel";
import { OrderTracker } from "@/components/order-tracker";
import { ProfileModal } from "@/components/profile-modal";
import { ToolTrace } from "@/components/tool-trace";
import type {
  AgentStreamEvent,
  AgentMetadata,
  CartOutput,
  ChatMessage,
  OrderOutput,
  PendingConfirmation,
  PublicUser,
} from "@/components/types";

const TOKEN_KEY = "twiggy-genie-token-v1";
const suggestions = [
  "Order something spicy under ₹300 within 30 minutes",
  "Show Jain-friendly dishes on R001",
  "Find egg dishes under ₹350 in Mumbai",
  "Show my cart",
];

function uid() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function welcome(user: PublicUser): ChatMessage {
  const name = user.email
    ? user.display_name?.split(" ")[0] ?? user.email.split("@")[0]
    : user.display_name && !user.display_name.startsWith("Eval guest")
      ? user.display_name.split(" ")[0]
      : "there";
  return {
    id: "welcome",
    role: "assistant",
    text: `Hi ${name}! I’m your guardrailed food genie. Tell me what you’re craving, your budget, or how soon you need it.\n\nI’ll only use options that match your ${user.diet} profile and allergen settings.`,
    toolCalls: [],
  };
}

export function TwiggyGenieApp() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [commerceBusy, setCommerceBusy] = useState(false);
  const [cart, setCart] = useState<CartOutput | null>(null);
  const [order, setOrder] = useState<OrderOutput | null>(null);
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const [agentMeta, setAgentMeta] = useState<AgentMetadata | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [toast, setToast] = useState("");
  const didInit = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3500);
  }, []);

  const saveSession = useCallback((nextToken: string, nextUser: PublicUser) => {
    localStorage.setItem(TOKEN_KEY, nextToken);
    setToken(nextToken);
    setUser(nextUser);
    setMessages([welcome(nextUser)]);
    setCart(null);
    setOrder(null);
    setPending(null);
    setInput("");
  }, []);

  const createDemo = useCallback(async () => {
    const result = await clientApi<{ token: string }>("/api/eval/token", "", {
      method: "POST",
      body: JSON.stringify({ diet: "veg", allergens: [], city: "Bengaluru", budget: 500 }),
    });
    const profile = await clientApi<{ user: PublicUser }>("/api/auth/profile", result.token);
    saveSession(result.token, profile.user);
  }, [saveSession]);

  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;
    async function initialize() {
      const saved = localStorage.getItem(TOKEN_KEY);
      try {
        if (saved) {
          const profile = await clientApi<{ user: PublicUser }>("/api/auth/profile", saved);
          saveSession(saved, profile.user);
        } else {
          await createDemo();
        }
      } catch {
        localStorage.removeItem(TOKEN_KEY);
        try {
          await createDemo();
        } catch (error) {
          notify(error instanceof Error ? error.message : "Could not initialize the demo");
        }
      } finally {
        setInitializing(false);
      }
    }
    void initialize();
  }, [createDemo, notify, saveSession]);

  const refreshCommerce = useCallback(async (silent = false) => {
    if (!token) return;
    if (!silent) setCommerceBusy(true);
    try {
      const [nextCart, orderList] = await Promise.all([
        clientApi<CartOutput>("/api/commerce/cart", token),
        clientApi<{ orders: OrderOutput[] }>("/api/commerce/orders?limit=1", token),
      ]);
      setCart(nextCart);
      const latest = orderList.orders[0];
      if (latest) {
        const tracked = await clientApi<OrderOutput>(`/api/commerce/orders/${encodeURIComponent(latest.order_id)}`, token);
        setOrder(tracked);
      } else {
        setOrder(null);
      }
    } catch (error) {
      if (!silent) notify(error instanceof Error ? error.message : "Could not refresh commerce state");
    } finally {
      if (!silent) setCommerceBusy(false);
    }
  }, [notify, token]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    clientApi<{ agent: AgentMetadata }>("/api/chat", token)
      .then((result) => { if (active) setAgentMeta(result.agent); })
      .catch(() => { /* The first chat meta event will retry this label. */ });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void refreshCommerce(true);
    const interval = setInterval(() => void refreshCommerce(true), 10000);
    return () => clearInterval(interval);
  }, [refreshCommerce, token]);

  useEffect(() => {
    if (!token || !order || ["DELIVERED", "CANCELLED"].includes(order.status)) return;
    const interval = setInterval(async () => {
      try {
        const tracked = await clientApi<OrderOutput>(`/api/commerce/orders/${encodeURIComponent(order.order_id)}`, token);
        setOrder(tracked);
      } catch {
        // The next interval retries; transient polling errors should not disrupt chat.
      }
    }, 2500);
    return () => clearInterval(interval);
  }, [order?.order_id, order?.status, token]);

  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTo({ top: element.scrollHeight, behavior: messages.some((message) => message.streaming) ? "auto" : "smooth" });
  }, [messages]);

  function updateAssistant(id: string, updater: (message: ChatMessage) => ChatMessage) {
    setMessages((current) => current.map((message) => message.id === id ? updater(message) : message));
  }

  async function sendMessage(raw?: string) {
    const text = (raw ?? input).trim();
    if (!text || !token || busy) return;
    setInput("");
    setBusy(true);
    const assistantId = uid();
    const history = messages.slice(-12).map((message) => ({ role: message.role, content: message.text }));
    setMessages((current) => [
      ...current,
      { id: uid(), role: "user", text, toolCalls: [] },
      { id: assistantId, role: "assistant", text: "", toolCalls: [], streaming: true },
    ]);

    const handleEvent = (event: AgentStreamEvent) => {
      switch (event.type) {
        case "meta":
          setAgentMeta({ mode: event.mode, provider: event.provider, model: event.model, fallbackReason: event.fallbackReason });
          break;
        case "text_delta":
          updateAssistant(assistantId, (message) => ({ ...message, text: message.text + event.delta }));
          break;
        case "usage":
          // Usage is consumed by eval reports; no provider credential is exposed.
          break;
        case "tool_start":
          updateAssistant(assistantId, (message) => ({
            ...message,
            toolCalls: [...message.toolCalls, { id: event.call_id ?? uid(), tool: event.tool, args: event.args, status: "running", startedAt: Date.now() }],
          }));
          break;
        case "tool_end":
          updateAssistant(assistantId, (message) => ({
            ...message,
            toolCalls: message.toolCalls.map((call) => {
              if (event.call_id ? call.id !== event.call_id : call.tool !== event.tool || call.status !== "running") return call;
              if (call.status !== "running") return call;
              return {
                ...call,
                // Tool-end arguments include server-derived values (for example
                // extra_confirmation), not just the model's initial proposal.
                args: event.args,
                status: event.error ? "error" : "done",
                output: event.output,
                error: event.error,
                durationMs: Date.now() - call.startedAt,
              };
            }),
          }));
          break;
        case "cart":
          setCart(event.cart);
          break;
        case "order":
          setOrder(event.order);
          break;
        case "message":
          updateAssistant(assistantId, (message) => ({ ...message, text: event.message }));
          break;
        case "pending":
          setPending(event.pending);
          break;
        case "error":
          updateAssistant(assistantId, (message) => ({ ...message, text: `${event.error.code}: ${event.error.message}`, isError: true, streaming: false }));
          break;
        case "done":
          updateAssistant(assistantId, (message) => ({ ...message, streaming: false }));
          break;
      }
    };

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          pending: pending ? { confirmation_id: pending.confirmation_id } : null,
          history,
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const error = (data as { error?: { code?: string; message?: string } }).error;
        throw new ClientApiError(error?.code ?? "HTTP_ERROR", error?.message ?? `Chat failed (${response.status})`);
      }
      if (!response.body) throw new Error("Streaming response is not supported by this browser");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const drain = (final = false) => {
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line.trim()) handleEvent(JSON.parse(line) as AgentStreamEvent);
        }
        if (final && buffer.trim()) {
          const leftover = buffer;
          buffer = "";
          handleEvent(JSON.parse(leftover) as AgentStreamEvent);
        }
      };
      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        drain(done);
        if (done) break;
      }
    } catch (error) {
      updateAssistant(assistantId, (message) => ({
        ...message,
        text: error instanceof Error ? error.message : "The chat connection failed. Please try again.",
        isError: true,
        streaming: false,
      }));
      setPending(null);
    } finally {
      setBusy(false);
      await refreshCommerce(true);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }

  function composerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  }

  async function signOut() {
    if (!token) return;
    setCommerceBusy(true);
    try {
      await clientApi("/api/auth/logout", token, { method: "POST" });
    } catch {
      // Local sign-out still proceeds if the token already expired.
    } finally {
      localStorage.removeItem(TOKEN_KEY);
      setToken(null); setUser(null); setCart(null); setOrder(null); setPending(null); setMessages([]);
      setProfileOpen(false); setCommerceBusy(false);
    }
  }

  async function clearCart() {
    if (!token || !cart?.items.length) return;
    if (!window.confirm("Clear every item from your cart?")) return;
    setCommerceBusy(true);
    try {
      const next = await clientApi<CartOutput>("/api/commerce/cart", token, { method: "DELETE" });
      setCart(next); setPending(null); notify("Cart cleared");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not clear cart");
    } finally {
      setCommerceBusy(false);
    }
  }

  async function advanceOrder() {
    if (!token || !order) return;
    setCommerceBusy(true);
    try {
      const next = await clientApi<OrderOutput>(`/api/commerce/orders/${encodeURIComponent(order.order_id)}/advance`, token, { method: "POST" });
      setOrder(next);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not advance order");
    } finally {
      setCommerceBusy(false);
    }
  }

  async function cancelOrder() {
    if (!token || !order) return;
    if (!window.confirm("Cancel this order?")) return;
    setCommerceBusy(true);
    try {
      const next = await clientApi<OrderOutput>(`/api/commerce/orders/${encodeURIComponent(order.order_id)}`, token, { method: "DELETE" });
      setOrder(next); notify("Order cancelled");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not cancel order");
    } finally {
      setCommerceBusy(false);
    }
  }

  if (initializing) {
    return <main className="grid min-h-screen place-items-center"><div className="flex flex-col items-center gap-5"><Logo /><div className="flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin text-brand-600" />Preparing your isolated demo…</div></div></main>;
  }

  if (!token || !user) {
    return <AuthScreen onAuthenticated={saveSession} onDemo={createDemo} />;
  }

  const runningTool = messages.flatMap((message) => message.toolCalls).reverse().find((call) => call.status === "running");

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-white/70 bg-[#fbfcfa]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1500px] items-center gap-4 px-4 py-3.5 sm:px-6">
          <Logo />
          <div className="ml-4 hidden items-center gap-2 rounded-full border border-brand-100 bg-brand-50 px-3 py-1.5 text-[11px] font-bold text-brand-700 lg:flex"><ShieldCheck size={14} />Backend guardrails active</div>
          <div className="ml-auto flex items-center gap-2">
            <div className="mr-1 hidden items-center gap-2 text-xs font-semibold text-slate-500 md:flex"><MapPin size={14} className="text-brand-600" />{user.city}</div>
            {!user.email && <button type="button" onClick={() => void createDemo()} className="hidden items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 sm:flex"><RotateCcw size={14} />New demo</button>}
            <button type="button" onClick={() => setProfileOpen(true)} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white py-1.5 pl-1.5 pr-3 shadow-sm transition hover:border-brand-200">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#173f2b] text-white"><UserRound size={16} /></span>
              <span className="hidden text-left sm:block"><span className="block max-w-[120px] truncate text-xs font-bold text-slate-700">{user.display_name ?? user.email ?? "Demo guest"}</span><span className="block text-[10px] capitalize text-brand-600">{user.diet} profile</span></span>
              <ChevronRight size={14} className="text-slate-400" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1500px] gap-5 px-4 py-5 sm:px-6 xl:grid-cols-[minmax(0,1fr)_370px]">
        <section className="chat-shadow flex h-[720px] min-w-0 flex-col overflow-hidden rounded-[24px] border border-white/90 bg-white xl:h-[calc(100vh-112px)] xl:min-h-[650px] xl:max-h-[920px]">
          <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
            <div className="relative grid h-10 w-10 place-items-center rounded-2xl bg-brand-500 text-white"><MessageSquareText size={19} /><span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-brand-400" /></div>
            <div><h1 className="text-[15px] font-extrabold text-[#173b25]">Ask Twiggy</h1><p className="mt-0.5 text-[11px] text-slate-400">Streaming tool agent • isolated to your profile</p></div>
            <div className={`ml-auto hidden items-center gap-2 rounded-lg px-3 py-1.5 font-mono text-[10px] sm:flex ${agentMeta?.mode === "llm" ? "bg-violet-50 text-violet-700" : "bg-slate-50 text-slate-500"}`} title={agentMeta?.fallbackReason === "no_api_key" ? "No provider API key is configured; using the deterministic fallback" : undefined}>
              <span className={`h-1.5 w-1.5 rounded-full ${agentMeta?.mode === "llm" ? "bg-violet-500" : "bg-brand-400"}`} />
              {agentMeta ? `mode: ${agentMeta.mode}${agentMeta.provider ? ` • ${agentMeta.provider} • ${agentMeta.model}` : agentMeta.fallbackReason ? " • no API key" : ""}` : "detecting agent mode…"}
            </div>
          </div>

          <div ref={scrollRef} className="scrollbar-thin flex-1 overflow-y-auto bg-gradient-to-b from-slate-50/50 to-white px-4 py-6 sm:px-6">
            <div className="mx-auto max-w-3xl space-y-5">
              {messages.map((message) => (
                <article key={message.id} className={`message-enter flex gap-3 ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                  {message.role === "assistant" && <div className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-brand-100 text-brand-700"><Sprout size={16} /></div>}
                  <div className={`min-w-0 max-w-[88%] sm:max-w-[82%] ${message.role === "user" ? "text-right" : ""}`}>
                    <div className={`inline-block whitespace-pre-wrap rounded-2xl px-4 py-3 text-left text-[13px] leading-6 shadow-sm ${message.role === "user" ? "rounded-br-md bg-[#173f2b] text-white" : message.isError ? "rounded-bl-md border border-red-100 bg-red-50 text-red-700" : "rounded-bl-md border border-slate-200/80 bg-white text-slate-600"}`}>
                      {message.text || (message.streaming ? (
                        <span className="flex h-6 items-center gap-2 text-xs text-slate-400">
                          <span className="flex gap-1"><i className="dot-typing h-1.5 w-1.5 rounded-full bg-brand-500" /><i className="dot-typing h-1.5 w-1.5 rounded-full bg-brand-500" /><i className="dot-typing h-1.5 w-1.5 rounded-full bg-brand-500" /></span>
                          {runningTool ? `Calling ${runningTool.tool}…` : "Thinking…"}
                        </span>
                      ) : "")}
                    </div>
                    {message.role === "assistant" && <div className="text-left"><ToolTrace calls={message.toolCalls} /></div>}
                  </div>
                </article>
              ))}

              {messages.length === 1 && !busy && (
                <div className="message-enter ml-11 max-w-2xl">
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400"><Sparkles size={12} className="text-brand-500" />Try a request</div>
                  <div className="flex flex-wrap gap-2">
                    {suggestions.map((suggestion) => <button key={suggestion} type="button" onClick={() => void sendMessage(suggestion)} className="rounded-full border border-brand-100 bg-brand-50/70 px-3.5 py-2 text-left text-xs font-semibold text-brand-800 transition hover:border-brand-300 hover:bg-brand-100">{suggestion}</button>)}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="border-t border-slate-100 bg-white p-4 sm:px-6">
            {pending && (
              <div className={`mb-3 flex items-start gap-3 rounded-xl border px-4 py-3 ${pending.stage === "second" ? "border-amber-200 bg-amber-50" : "border-brand-200 bg-brand-50"}`}>
                {pending.stage === "second" ? <CircleAlert size={18} className="mt-0.5 shrink-0 text-amber-600" /> : <ShieldCheck size={18} className="mt-0.5 shrink-0 text-brand-600" />}
                <div className="min-w-0 flex-1"><div className="text-xs font-extrabold text-slate-700">Preview ready • {inr(pending.total)}</div><p className="mt-0.5 text-[11px] leading-4 text-slate-500">{pending.stage === "second" ? "High-value order: reply yes once more for the second confirmation." : "Reply yes to place this exact cart, or edit it to invalidate the preview."}</p></div>
                <button type="button" onClick={() => void sendMessage("yes")} disabled={busy} className="rounded-lg bg-[#173f2b] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">Yes</button>
              </div>
            )}
            <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-2 transition focus-within:border-brand-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-brand-50">
              <textarea ref={inputRef} rows={1} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={composerKeyDown} disabled={busy} placeholder={pending ? "Reply yes, or ask for a change…" : "What are you craving?"} aria-label="Message Twiggy" className="scrollbar-thin max-h-28 min-h-[42px] flex-1 resize-none bg-transparent px-3 py-2.5 text-sm leading-6 text-slate-700 outline-none placeholder:text-slate-400 disabled:opacity-60" />
              <button type="button" onClick={() => void sendMessage()} disabled={!input.trim() || busy} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-600 text-white shadow-md shadow-brand-600/20 transition hover:bg-brand-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none" aria-label="Send message">{busy ? <LoaderCircle size={18} className="animate-spin" /> : <ArrowUp size={19} strokeWidth={2.5} />}</button>
            </div>
            <div className="mt-2 flex items-center justify-center gap-1.5 text-[10px] text-slate-400"><ShieldCheck size={11} className="text-brand-500" />Enter to send • Shift+Enter for a new line • Preview + yes required for every order</div>
          </div>
        </section>

        <aside className="space-y-5">
          <CartPanel cart={cart} user={user} busy={commerceBusy || busy} onPreview={() => void sendMessage("preview my cart")} onClear={() => void clearCart()} />
          <OrderTracker order={order} busy={commerceBusy} onRefresh={() => void refreshCommerce()} onAdvance={() => void advanceOrder()} onCancel={() => void cancelOrder()} />
          <div className="flex items-center justify-center gap-4 px-3 py-1 text-[10px] font-semibold text-slate-400">
            <span className="flex items-center gap-1"><Check size={11} className="text-brand-500" />Diet checked</span>
            <span className="flex items-center gap-1"><Check size={11} className="text-brand-500" />Allergens blocked</span>
            <span className="flex items-center gap-1"><Leaf size={11} className="text-brand-500" />Single-use confirmation</span>
          </div>
        </aside>
      </main>

      {profileOpen && <ProfileModal user={user} token={token} onClose={() => setProfileOpen(false)} onSignOut={signOut} onSaved={(nextUser) => { setUser(nextUser); setPending(null); setProfileOpen(false); notify("Preferences saved"); void refreshCommerce(true); }} />}
      {toast && <div role="status" className="fixed bottom-5 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#173f2b] px-5 py-3 text-xs font-bold text-white shadow-2xl"><Check size={15} className="text-emerald-300" />{toast}</div>}
    </div>
  );
}
