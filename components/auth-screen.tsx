"use client";

import { FormEvent, useState } from "react";
import { ArrowRight, Check, Leaf, LoaderCircle, LockKeyhole, Mail, MapPin, MessageSquareText, ShieldCheck, Sprout, UserRound } from "lucide-react";
import { Logo } from "@/components/logo";
import { clientApi } from "@/components/client-utils";
import type { PublicUser } from "@/components/types";

export function AuthScreen({
  onAuthenticated,
  onDemo,
}: {
  onAuthenticated: (token: string, user: PublicUser) => void;
  onDemo: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [diet, setDiet] = useState("veg");
  const [city, setCity] = useState("Bengaluru");
  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const path = mode === "login" ? "/api/auth/login" : "/api/auth/signup";
      const body = mode === "login"
        ? { email, password }
        : { email, password, display_name: name || undefined, diet, city, allergens: [], budget: 500 };
      const result = await clientApi<{ token: string; user: PublicUser }>(path, "", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { Authorization: "" },
      });
      onAuthenticated(result.token, result.user);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to authenticate");
    } finally {
      setBusy(false);
    }
  }

  async function demo() {
    setDemoBusy(true);
    setError("");
    try {
      await onDemo();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to create a demo");
    } finally {
      setDemoBusy(false);
    }
  }

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-7xl">
        <Logo />
        <div className="mt-10 grid overflow-hidden rounded-[30px] border border-white/80 bg-white shadow-[0_28px_90px_rgba(27,62,45,0.12)] lg:min-h-[680px] lg:grid-cols-[1.08fr_0.92fr]">
          <section className="relative overflow-hidden bg-[#103f2d] p-8 text-white sm:p-12 lg:p-16">
            <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full border-[55px] border-white/[0.035]" />
            <div className="absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-brand-400/10 blur-2xl" />
            <div className="relative flex h-full flex-col">
              <div className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-300/10 px-3 py-1.5 text-xs font-semibold text-emerald-100">
                <ShieldCheck size={15} /> Guardrails in code, not just prompts
              </div>
              <h1 className="mt-8 max-w-xl text-4xl font-extrabold leading-[1.08] tracking-[-0.045em] sm:text-5xl lg:text-6xl">
                Food ordering that respects <span className="text-emerald-300">every boundary.</span>
              </h1>
              <p className="mt-6 max-w-lg text-base leading-7 text-emerald-50/70 sm:text-lg">
                Chat naturally, inspect every tool call, and place an order only after an exact, single-use preview confirmation.
              </p>
              <div className="mt-10 grid max-w-lg gap-4 sm:grid-cols-3">
                {[
                  { icon: Leaf, title: "Diet safe", text: "Jain, veg, egg & non-veg" },
                  { icon: MessageSquareText, title: "Transparent", text: "Streaming MCP tool trace" },
                  { icon: Check, title: "Confirmed", text: "Single-use order gates" },
                ].map((feature) => (
                  <div key={feature.title} className="rounded-2xl border border-white/10 bg-white/[0.055] p-4 backdrop-blur">
                    <feature.icon size={20} className="text-emerald-300" />
                    <div className="mt-3 text-sm font-bold">{feature.title}</div>
                    <div className="mt-1 text-xs leading-5 text-emerald-50/55">{feature.text}</div>
                  </div>
                ))}
              </div>
              <div className="mt-auto hidden pt-12 lg:block">
                <div className="flex items-center gap-3 text-xs text-emerald-50/50">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_0_5px_rgba(52,211,153,0.1)]" />
                  Next.js • Prisma • SQLite • Streamable HTTP MCP
                </div>
              </div>
            </div>
          </section>

          <section className="flex items-center p-7 sm:p-12">
            <div className="mx-auto w-full max-w-md">
              <div className="flex rounded-xl bg-slate-100 p-1">
                {(["login", "signup"] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => { setMode(item); setError(""); }}
                    className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold transition ${mode === item ? "bg-white text-[#173d2a] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                  >
                    {item === "login" ? "Sign in" : "Create account"}
                  </button>
                ))}
              </div>
              <h2 className="mt-8 text-2xl font-extrabold tracking-tight text-[#17351f]">
                {mode === "login" ? "Welcome back" : "Create your profile"}
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                {mode === "login" ? "Use your email to access your carts and orders." : "Your diet and delivery profile keep every cart isolated."}
              </p>
              <form onSubmit={submit} className="mt-7 space-y-4">
                {mode === "signup" && (
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-bold text-slate-600">Name</span>
                    <div className="relative">
                      <UserRound size={17} className="absolute left-3.5 top-3.5 text-slate-400" />
                      <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Asha" className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-11 pr-4 text-sm outline-none transition focus:border-brand-400" />
                    </div>
                  </label>
                )}
                <label className="block">
                  <span className="mb-1.5 block text-xs font-bold text-slate-600">Email</span>
                  <div className="relative">
                    <Mail size={17} className="absolute left-3.5 top-3.5 text-slate-400" />
                    <input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-11 pr-4 text-sm outline-none transition focus:border-brand-400" />
                  </div>
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-bold text-slate-600">Password</span>
                  <div className="relative">
                    <LockKeyhole size={17} className="absolute left-3.5 top-3.5 text-slate-400" />
                    <input required minLength={mode === "signup" ? 8 : 1} type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === "signup" ? "At least 8 characters" : "Your password"} className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-11 pr-4 text-sm outline-none transition focus:border-brand-400" />
                  </div>
                </label>
                {mode === "signup" && (
                  <div className="grid grid-cols-2 gap-3">
                    <label>
                      <span className="mb-1.5 block text-xs font-bold text-slate-600">Diet</span>
                      <div className="relative">
                        <Leaf size={16} className="absolute left-3 top-3.5 text-slate-400" />
                        <select value={diet} onChange={(event) => setDiet(event.target.value)} className="w-full appearance-none rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-3 text-sm outline-none focus:border-brand-400">
                          <option value="veg">Vegetarian</option><option value="jain">Jain</option><option value="eggetarian">Eggetarian</option><option value="nonveg">Non-veg</option>
                        </select>
                      </div>
                    </label>
                    <label>
                      <span className="mb-1.5 block text-xs font-bold text-slate-600">City</span>
                      <div className="relative">
                        <MapPin size={16} className="absolute left-3 top-3.5 text-slate-400" />
                        <select value={city} onChange={(event) => setCity(event.target.value)} className="w-full appearance-none rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-3 text-sm outline-none focus:border-brand-400">
                          {["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune", "Kolkata"].map((item) => <option key={item}>{item}</option>)}
                        </select>
                      </div>
                    </label>
                  </div>
                )}
                {error && <div role="alert" className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
                <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3.5 text-sm font-bold text-white shadow-lg shadow-brand-600/20 transition hover:bg-brand-700 disabled:cursor-wait disabled:opacity-60">
                  {busy ? <LoaderCircle size={18} className="animate-spin" /> : <Sprout size={18} />}
                  {mode === "login" ? "Sign in securely" : "Create my account"}
                  {!busy && <ArrowRight size={17} />}
                </button>
              </form>
              <div className="my-6 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-widest text-slate-400"><span className="h-px flex-1 bg-slate-200" />or<span className="h-px flex-1 bg-slate-200" /></div>
              <button type="button" onClick={demo} disabled={demoBusy} className="flex w-full items-center justify-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-5 py-3.5 text-sm font-bold text-brand-800 transition hover:bg-brand-100 disabled:opacity-60">
                {demoBusy ? <LoaderCircle size={18} className="animate-spin" /> : <Sprout size={18} />} Continue with an isolated demo
              </button>
              <p className="mt-4 text-center text-xs leading-5 text-slate-400">No password needed. A fresh user, cart, and order history are created for you.</p>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
