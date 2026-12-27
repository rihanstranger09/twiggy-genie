"use client";

import { ArrowRight, Clock3, Leaf, MapPin, ShieldAlert, ShoppingBag, Trash2 } from "lucide-react";
import { inr } from "@/components/client-utils";
import type { CartOutput, PublicUser } from "@/components/types";

const dietLabels: Record<string, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-veg",
};

export function CartPanel({
  cart,
  user,
  busy,
  onPreview,
  onClear,
}: {
  cart: CartOutput | null;
  user: PublicUser;
  busy: boolean;
  onPreview: () => void;
  onClear: () => void;
}) {
  const itemCount = cart?.item_count ?? 0;
  const budgetUsed = user.budget && cart ? Math.min(100, (cart.total / user.budget) * 100) : 0;
  const overBudget = Boolean(user.budget && cart && cart.total > user.budget);

  return (
    <section className="chat-shadow overflow-hidden rounded-[22px] border border-white/90 bg-white">
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
        <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700"><ShoppingBag size={18} /></div>
        <div>
          <h2 className="text-sm font-extrabold text-[#183824]">Your cart</h2>
          <p className="text-[11px] text-slate-400">{itemCount} {itemCount === 1 ? "item" : "items"} • live</p>
        </div>
        {itemCount > 0 && (
          <button type="button" onClick={onClear} disabled={busy} className="ml-auto rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-500" title="Clear cart" aria-label="Clear cart">
            <Trash2 size={16} />
          </button>
        )}
      </div>

      <div className="border-b border-slate-100 bg-gradient-to-br from-brand-50/80 to-emerald-50/30 px-5 py-4">
        <div className="flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-white px-2.5 py-1 text-[11px] font-bold text-brand-800"><Leaf size={12} />{dietLabels[user.diet] ?? user.diet}</span>
          {user.allergens.length === 0 ? (
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-500">No allergens</span>
          ) : user.allergens.map((allergen) => (
            <span key={allergen} className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700"><ShieldAlert size={11} />{allergen.replaceAll("_", " ")}</span>
          ))}
        </div>
        <div className="mt-3 flex items-start gap-1.5 text-[11px] leading-4 text-slate-500"><MapPin size={13} className="mt-0.5 shrink-0 text-brand-600" /><span className="line-clamp-2">{user.address_line} • {user.city}</span></div>
      </div>

      <div className="scrollbar-thin max-h-[320px] min-h-[190px] overflow-y-auto px-5 py-2">
        {!cart ? (
          <div className="grid min-h-[190px] place-items-center text-sm text-slate-400">Loading cart…</div>
        ) : cart.items.length === 0 ? (
          <div className="grid min-h-[190px] place-items-center py-8 text-center">
            <div>
              <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-slate-50 text-slate-300"><ShoppingBag size={26} /></div>
              <p className="mt-3 text-sm font-bold text-slate-600">Your cart is waiting</p>
              <p className="mx-auto mt-1 max-w-[220px] text-xs leading-5 text-slate-400">Ask for a dish or cuisine and safe options will appear here.</p>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {cart.items.map((item) => (
              <article key={item.cart_item_id} className="py-4">
                <div className="flex items-start gap-3">
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ring-4 ${item.veg_type === "veg" ? "bg-green-500 ring-green-50" : item.veg_type === "egg" ? "bg-amber-500 ring-amber-50" : "bg-red-500 ring-red-50"}`} title={item.veg_type} />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[13px] font-bold leading-5 text-slate-700">{item.name}</h3>
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">{item.restaurant_name} • {item.dish_id}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">Qty {item.quantity}</span>
                      <span className="rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-600">Spice {item.spice_level}/5</span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-400"><Clock3 size={10} />{item.eta_minutes} min</span>
                    </div>
                    {item.allergens.length > 0 && <p className="mt-2 text-[10px] font-medium text-red-400">Contains: {item.allergens.join(", ").replaceAll("_", " ")}</p>}
                  </div>
                  <div className="text-right text-[13px] font-extrabold text-slate-700">{inr(item.line_total)}</div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-slate-100 bg-slate-50/50 px-5 py-4">
        <div className="space-y-2 text-xs">
          <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>{inr(cart?.subtotal ?? 0)}</span></div>
          <div className="flex justify-between text-slate-500"><span>Delivery</span><span className="font-semibold text-brand-600">{cart?.delivery_fee ? inr(cart.delivery_fee) : "FREE"}</span></div>
          <div className="flex items-baseline justify-between border-t border-slate-200 pt-2"><span className="font-bold text-slate-700">Total</span><span className="text-xl font-extrabold tracking-tight text-[#173b25]">{inr(cart?.total ?? 0)}</span></div>
        </div>
        {user.budget && (
          <div className="mt-3">
            <div className="flex justify-between text-[10px] font-semibold"><span className={overBudget ? "text-red-500" : "text-slate-400"}>{overBudget ? "Over budget" : "Budget"}</span><span className={overBudget ? "text-red-500" : "text-slate-500"}>{inr(cart?.total ?? 0)} / {inr(user.budget)}</span></div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full transition-all ${overBudget ? "bg-red-400" : "bg-brand-400"}`} style={{ width: `${budgetUsed}%` }} /></div>
          </div>
        )}
        <button type="button" disabled={!itemCount || busy} onClick={onPreview} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#173f2b] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#0e3220] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400">
          Preview exact order <ArrowRight size={16} />
        </button>
        <p className="mt-2 text-center text-[10px] text-slate-400">Nothing is placed without your explicit yes.</p>
      </div>
    </section>
  );
}
