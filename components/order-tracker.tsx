"use client";

import { Bike, Check, ChefHat, CircleAlert, ClipboardCheck, Clock3, PackageCheck, PackageOpen, RefreshCw, Ban, FastForward } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { inr, shortId } from "@/components/client-utils";
import type { OrderOutput } from "@/components/types";

const flow: Array<{ status: OrderOutput["status"]; label: string; icon: LucideIcon }> = [
  { status: "PLACED", label: "Placed", icon: ClipboardCheck },
  { status: "ACCEPTED", label: "Accepted", icon: Check },
  { status: "PREPARING", label: "Preparing", icon: ChefHat },
  { status: "OUT_FOR_DELIVERY", label: "On the way", icon: Bike },
  { status: "DELIVERED", label: "Delivered", icon: PackageCheck },
];

export function OrderTracker({
  order,
  busy,
  onRefresh,
  onAdvance,
  onCancel,
}: {
  order: OrderOutput | null;
  busy: boolean;
  onRefresh: () => void;
  onAdvance: () => void;
  onCancel: () => void;
}) {
  const currentIndex = order ? flow.findIndex((step) => step.status === order.status) : -1;
  const active = Boolean(order && !["DELIVERED", "CANCELLED"].includes(order.status));

  return (
    <section className="chat-shadow overflow-hidden rounded-[22px] border border-white/90 bg-white">
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
        <div className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50 text-amber-600"><Bike size={18} /></div>
        <div>
          <h2 className="text-sm font-extrabold text-[#183824]">Order status</h2>
          <p className="text-[11px] text-slate-400">{order ? `#${shortId(order.order_id)}` : "No order yet"}</p>
        </div>
        {active && <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-[10px] font-bold text-brand-700"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-500" />LIVE</span>}
      </div>

      {!order ? (
        <div className="grid min-h-[210px] place-items-center px-6 py-8 text-center">
          <div>
            <PackageOpen size={30} className="mx-auto text-slate-300" />
            <p className="mt-3 text-sm font-bold text-slate-600">No orders yet</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">Your confirmed order and its live lifecycle will appear here.</p>
          </div>
        </div>
      ) : (
        <div className="px-5 py-5">
          {order.status === "CANCELLED" ? (
            <div className="mb-5 flex items-center gap-3 rounded-xl border border-red-100 bg-red-50 p-3 text-red-700"><CircleAlert size={20} /><div><div className="text-sm font-bold">Order cancelled</div><div className="text-xs opacity-75">No further status updates will occur.</div></div></div>
          ) : (
            <div className="relative mb-6 mt-2 grid grid-cols-5">
              <div className="absolute left-[10%] right-[10%] top-[15px] h-0.5 bg-slate-100" />
              <div className="absolute left-[10%] top-[15px] h-0.5 bg-brand-400 transition-all duration-500" style={{ width: `${Math.max(0, currentIndex) * 20}%` }} />
              {flow.map((step, index) => {
                const complete = index < currentIndex || order.status === "DELIVERED";
                const current = index === currentIndex && order.status !== "DELIVERED";
                return (
                  <div key={step.status} className="relative z-10 flex flex-col items-center text-center">
                    <div className={`grid h-8 w-8 place-items-center rounded-full border-2 transition ${complete ? "border-brand-500 bg-brand-500 text-white" : current ? "border-brand-500 bg-white text-brand-600 ring-4 ring-brand-100" : "border-slate-200 bg-white text-slate-300"}`}>
                      {complete ? <Check size={14} strokeWidth={3} /> : <step.icon size={13} className={current ? "animate-pulse" : ""} />}
                    </div>
                    <span className={`mt-2 text-[9px] font-bold leading-3 ${current || complete ? "text-brand-700" : "text-slate-400"}`}>{step.label}</span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-3 divide-x divide-slate-100 rounded-xl bg-slate-50 py-3 text-center">
            <div><div className="text-sm font-extrabold text-slate-700">{inr(order.total)}</div><div className="mt-0.5 text-[9px] uppercase tracking-wider text-slate-400">Total</div></div>
            <div><div className="text-sm font-extrabold text-slate-700">{order.item_count}</div><div className="mt-0.5 text-[9px] uppercase tracking-wider text-slate-400">Items</div></div>
            <div><div className="flex items-center justify-center gap-1 text-sm font-extrabold text-slate-700"><Clock3 size={12} />{order.eta_minutes}m</div><div className="mt-0.5 text-[9px] uppercase tracking-wider text-slate-400">Est. ETA</div></div>
          </div>

          <div className="mt-4 space-y-2.5">
            {order.status_history.slice(-3).reverse().map((event, index) => (
              <div key={`${event.at}-${event.status}`} className="flex gap-2.5 text-[11px]">
                <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${index === 0 ? "bg-brand-500" : "bg-slate-300"}`} />
                <div className="min-w-0 flex-1"><span className="font-semibold text-slate-600">{event.status.toLowerCase().replaceAll("_", " ")}</span><p className="truncate text-slate-400">{event.note}</p></div>
                <time className="shrink-0 text-[9px] text-slate-400">{new Date(event.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
              </div>
            ))}
          </div>

          <div className="mt-5 flex gap-2">
            <button type="button" onClick={onRefresh} disabled={busy} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"><RefreshCw size={13} className={busy ? "animate-spin" : ""} />Refresh</button>
            {active && <button type="button" onClick={onAdvance} disabled={busy} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-[11px] font-bold text-brand-700 transition hover:bg-brand-100 disabled:opacity-50"><FastForward size={13} />Advance demo</button>}
            {active && <button type="button" onClick={onCancel} disabled={busy} className="grid w-9 place-items-center rounded-lg border border-red-100 text-red-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50" title="Cancel order" aria-label="Cancel order"><Ban size={14} /></button>}
          </div>
        </div>
      )}
    </section>
  );
}
