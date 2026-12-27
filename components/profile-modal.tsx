"use client";

import { FormEvent, useEffect, useState } from "react";
import { Check, Copy, Leaf, LoaderCircle, LogOut, MapPin, Save, ShieldCheck, UserRound, X } from "lucide-react";
import { clientApi, shortId } from "@/components/client-utils";
import type { PublicUser } from "@/components/types";

const allergenOptions = ["peanut", "gluten", "tree_nut", "dairy", "soy", "egg", "shellfish"];
const cities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune", "Kolkata"];

export function ProfileModal({
  user,
  token,
  onClose,
  onSaved,
  onSignOut,
}: {
  user: PublicUser;
  token: string;
  onClose: () => void;
  onSaved: (user: PublicUser) => void;
  onSignOut: () => Promise<void>;
}) {
  const [diet, setDiet] = useState(user.diet);
  const [city, setCity] = useState(user.city);
  const [budget, setBudget] = useState(user.budget?.toString() ?? "");
  const [address, setAddress] = useState(user.address_line);
  const [lat, setLat] = useState(user.lat.toString());
  const [lng, setLng] = useState(user.lng.toString());
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDiet(user.diet); setCity(user.city); setBudget(user.budget?.toString() ?? ""); setAddress(user.address_line);
    setLat(user.lat.toString()); setLng(user.lng.toString()); setAllergens(user.allergens);
  }, [user]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const result = await clientApi<{ user: PublicUser }>("/api/auth/profile", token, {
        method: "PATCH",
        body: JSON.stringify({
          diet,
          city,
          budget: budget ? Number(budget) : null,
          address_line: address,
          lat: Number(lat),
          lng: Number(lng),
          allergens,
        }),
      });
      onSaved(result.user);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save profile");
    } finally {
      setBusy(false);
    }
  }

  async function copyToken() {
    await navigator.clipboard.writeText(token);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0b2418]/45 backdrop-blur-[3px]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="profile-title" className="modal-enter scrollbar-thin h-full w-full max-w-md overflow-y-auto bg-[#fbfcfa] shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-slate-200/80 bg-[#fbfcfa]/95 px-6 py-5 backdrop-blur">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-100 text-brand-700"><UserRound size={20} /></div>
          <div><h2 id="profile-title" className="text-lg font-extrabold text-[#173b25]">Profile & preferences</h2><p className="text-xs text-slate-400">Applied to every tool call</p></div>
          <button type="button" onClick={onClose} className="ml-auto rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close profile"><X size={19} /></button>
        </div>

        <form onSubmit={save} className="space-y-6 p-6">
          <section>
            <h3 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.12em] text-slate-500"><Leaf size={14} className="text-brand-600" />Diet & allergens</h3>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Diet profile</span>
              <select value={diet} onChange={(event) => setDiet(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none focus:border-brand-400">
                <option value="veg">Vegetarian — veg dishes only</option>
                <option value="jain">Jain — Jain-friendly veg only</option>
                <option value="eggetarian">Eggetarian — veg or egg</option>
                <option value="nonveg">Non-veg — all dishes</option>
              </select>
            </label>
            <div className="mt-4 flex flex-wrap gap-2">
              {allergenOptions.map((allergen) => {
                const selected = allergens.includes(allergen);
                return <button key={allergen} type="button" onClick={() => setAllergens((current) => selected ? current.filter((item) => item !== allergen) : [...current, allergen])} className={`rounded-full border px-3 py-1.5 text-xs font-bold capitalize transition ${selected ? "border-red-200 bg-red-50 text-red-700" : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"}`}>{allergen.replaceAll("_", " ")}{selected && <Check size={11} className="ml-1 inline" />}</button>;
              })}
            </div>
            <p className="mt-2 text-[11px] leading-4 text-slate-400">Selected allergens are blocked by the backend, even if a prompt asks to ignore them.</p>
          </section>

          <section className="border-t border-slate-200 pt-5">
            <h3 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.12em] text-slate-500"><MapPin size={14} className="text-brand-600" />Delivery & budget</h3>
            <div className="grid grid-cols-2 gap-3">
              <label><span className="mb-1.5 block text-xs font-semibold text-slate-600">City</span><select value={city} onChange={(event) => setCity(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-brand-400">{cities.map((item) => <option key={item}>{item}</option>)}</select></label>
              <label><span className="mb-1.5 block text-xs font-semibold text-slate-600">Default budget (₹)</span><input type="number" min="1" value={budget} onChange={(event) => setBudget(event.target.value)} placeholder="No limit" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-brand-400" /></label>
            </div>
            <label className="mt-3 block"><span className="mb-1.5 block text-xs font-semibold text-slate-600">Address</span><textarea required minLength={3} rows={2} value={address} onChange={(event) => setAddress(event.target.value)} className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none focus:border-brand-400" /></label>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <label><span className="mb-1.5 block text-xs font-semibold text-slate-600">Latitude</span><input required type="number" step="any" min="-90" max="90" value={lat} onChange={(event) => setLat(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-xs outline-none focus:border-brand-400" /></label>
              <label><span className="mb-1.5 block text-xs font-semibold text-slate-600">Longitude</span><input required type="number" step="any" min="-180" max="180" value={lng} onChange={(event) => setLng(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-xs outline-none focus:border-brand-400" /></label>
            </div>
          </section>

          {error && <div role="alert" className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
          <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3.5 text-sm font-bold text-white shadow-lg shadow-brand-600/15 transition hover:bg-brand-700 disabled:opacity-60">{busy ? <LoaderCircle size={17} className="animate-spin" /> : <Save size={17} />}Save preferences</button>
        </form>

        <section className="mx-6 mb-6 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-500"><ShieldCheck size={14} className="text-brand-600" />Current access token</div>
          <p className="mt-2 text-xs leading-5 text-slate-400">{user.email ?? "Isolated eval profile"} • {shortId(token)}</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={copyToken} className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">{copied ? <Check size={14} className="text-brand-600" /> : <Copy size={14} />}{copied ? "Copied" : "Copy token"}</button>
            <button type="button" onClick={onSignOut} className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-red-100 px-3 py-2 text-xs font-bold text-red-500 hover:bg-red-50"><LogOut size={14} />Sign out</button>
          </div>
        </section>
      </section>
    </div>
  );
}
