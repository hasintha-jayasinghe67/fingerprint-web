"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { apiUrl } from "@/lib/api";
import { useAuth, isAdminOrAbove } from "@/lib/AuthContext";
import SiteHeader from "@/components/site-header";

// -------------------------------------------------------
// Types
// -------------------------------------------------------

interface Prefect {
  id: number;
  name: string;
  class: string | null;
  code: string | null;
  pin: string;
  registered: boolean;
  created_at: string;
}

// -------------------------------------------------------
// Main Component
// -------------------------------------------------------

export default function AddPrefectPage() {
  const router = useRouter();
  const { authenticated, user } = useAuth();
  const canWrite = isAdminOrAbove(user);

  // Form state
  const [name, setName] = useState("");
  const [prefectClass, setPrefectClass] = useState("");
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [enrolled, setEnrolled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // After creation
  const [created, setCreated] = useState<Prefect | null>(null);
  const [registering, setRegistering] = useState(false);
  const [registerResult, setRegisterResult] = useState<string | null>(null);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [registrationDone, setRegistrationDone] = useState(false);

  // Prefects list
  const [prefects, setPrefects] = useState<Prefect[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const fetchPrefects = useCallback(async () => {
    try {
      const res = await fetch(apiUrl("/api/prefects"));
      if (res.ok) {
        const data = await res.json();
        setPrefects(data.prefects);
        // Keep the "created" card in sync with the DB registration flag
        setCreated((prev) => {
          if (!prev) return prev;
          const fresh = data.prefects.find((p: Prefect) => p.id === prev.id);
          return fresh ? { ...fresh } : prev;
        });
      }
    } catch {
      // silent
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (authenticated && !canWrite) {
      router.push("/");
    }
  }, [authenticated, canWrite, router]);

  useEffect(() => {
    if (!canWrite) return;
    fetchPrefects();
  }, [fetchPrefects, canWrite]);

  // Once enrollment is queued, poll until the device confirms the
  // fingerprint was actually stored (registered -> true) or 3 min pass.
  useEffect(() => {
    if (!registrationDone || !created?.id) return;
    const createdId = created.id;
    const startedAt = Date.now();
    const interval = setInterval(async () => {
      if (Date.now() - startedAt > 3 * 60 * 1000) {
        setRegistrationDone(false);
        return;
      }
      try {
        const res = await fetch(apiUrl("/api/prefects"));
        if (!res.ok) return;
        const list: Prefect[] = (await res.json()).prefects || [];
        setPrefects(list);
        const target = list.find((p) => p.id === createdId);
        if (target) {
          setCreated(target);
          if (target.registered) {
            setRegistrationDone(false);
            setRegisterResult(
              "Fingerprint confirmed! The prefect is now enrolled on the device."
            );
          }
        }
      } catch {
        // keep polling
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [registrationDone, created?.id]);

  // -------------------------------------------------------
  // Create prefect
  // -------------------------------------------------------

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(apiUrl("/api/prefects"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          class: prefectClass,
          code: code || undefined,
          pin: pin.trim() || undefined,
          enrolled,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to create prefect");
      }

      const prefect: Prefect = await res.json();
      setCreated(prefect);
      setRegisterResult(null);
      setRegisterError(null);
      setRegistrationDone(false);
      setName("");
      setPrefectClass("");
      setCode("");
      setPin("");
      setEnrolled(false);
      fetchPrefects();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSubmitting(false);
    }
  }

  // -------------------------------------------------------
  // Register on device
  // -------------------------------------------------------

  async function handleRegisterDevice(prefectId: number) {
    setRegistering(true);
    setRegisterResult(null);
    setRegisterError(null);

    try {
      const res = await fetch(apiUrl(`/api/prefects/${prefectId}/register-device`), {
        method: "POST",
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to register on device");
      }

      setRegisterResult(
        "Enrollment started — the device is prompting for a fingerprint. Waiting for confirmation..."
      );
      setRegistrationDone(true);
      fetchPrefects();
    } catch (err) {
      setRegisterError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setRegistering(false);
    }
  }

  // -------------------------------------------------------
  // Delete prefect
  // -------------------------------------------------------

  async function handleDelete(id: number) {
    setDeletingId(id);
    try {
      const res = await fetch(apiUrl(`/api/prefects/${id}`), { method: "DELETE" });
      if (res.ok) {
        setPrefects((prev) => prev.filter((p) => p.id !== id));
        if (created?.id === id) setCreated(null);
      }
    } finally {
      setDeletingId(null);
    }
  }

  // -------------------------------------------------------
  // Render
  // -------------------------------------------------------

  if (!authenticated || !canWrite) return null;

  return (
    <div className="min-h-screen">
      <SiteHeader title="Add House Prefect" backTo="/" maxWidth="5xl" />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Left: Form */}
          <div>
            {/* Success card */}
            {created && (
              <div className="mb-6 bg-emerald-50 border border-emerald-200 rounded-lg p-6">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-emerald-800">
                    Prefect Created
                  </h3>
                  {created.registered && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-600 text-white">
                      Enrolled
                    </span>
                  )}
                </div>
                <div className="space-y-2 text-sm text-emerald-800 mb-4">
                  <p>
                    <strong>Name:</strong> {created.name}
                  </p>
                  {created.class && (
                    <p>
                      <strong>Class:</strong> {created.class}
                    </p>
                  )}
                  {created.code && (
                    <p>
                      <strong>Code:</strong> {created.code}
                    </p>
                  )}
                  <p>
                    <strong>PIN:</strong>{" "}
                    <span className="font-mono bg-white px-2 py-0.5 rounded">
                      {created.pin}
                    </span>
                  </p>
                  <p>
                    <strong>Enrolled:</strong> {created.registered ? "Yes" : "No"}
                  </p>
                </div>

                {/* Device registration status */}
                {registerResult && (
                  <div
                    className={`p-3 rounded-md text-sm mb-3 flex items-start gap-2 ${
                      created.registered
                        ? "bg-emerald-600 text-white"
                        : "bg-emerald-100 text-emerald-800"
                    }`}
                  >
                    {!created.registered && (
                      <span className="mt-0.5 w-3.5 h-3.5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin shrink-0" />
                    )}
                    {registerResult}
                  </div>
                )}
                {registerError && (
                  <div className="p-3 bg-red-100 rounded-md text-sm text-red-700 mb-3">
                    {registerError}
                  </div>
                )}

                <div className="flex gap-3">
                  {!created.registered && (
                    <button
                      onClick={() => handleRegisterDevice(created.id)}
                      disabled={registering || registrationDone}
                      className="flex-1 px-4 py-2.5 rounded-md bg-slate-800 text-white text-sm font-semibold hover:bg-slate-900 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      {registering || registrationDone ? (
                        <span className="flex items-center justify-center gap-2">
                          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          {registrationDone ? "Awaiting fingerprint..." : "Queuing..."}
                        </span>
                      ) : (
                        "Register Fingerprint on Device"
                      )}
                    </button>
                  )}
                  <button
                    onClick={() => setCreated(null)}
                    className="px-4 py-2.5 rounded-md bg-white border border-slate-200 text-slate-600 text-sm font-medium hover:bg-slate-50 transition-colors"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {/* Registration form */}
            <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-6">
              <h2 className="text-lg font-semibold tracking-tight text-slate-800 mb-4">
                New Prefect Details
              </h2>

              {error && (
                <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-700">
                  {error}
                </div>
              )}

              <form onSubmit={handleCreate} className="space-y-5">
                <div>
                  <label
                    htmlFor="name"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Name with initials <span className="text-red-700">*</span>
                  </label>
                  <input
                    id="name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    placeholder="e.g. H. Perera"
                    className="w-full px-3.5 py-2.5 rounded-md border border-slate-300 bg-white text-slate-900 text-sm placeholder:text-slate-600 transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="class"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Class <span className="text-red-700">*</span>
                  </label>
                  <input
                    id="class"
                    type="text"
                    value={prefectClass}
                    onChange={(e) => setPrefectClass(e.target.value)}
                    required
                    placeholder="e.g. 10A"
                    className="w-full px-3.5 py-2.5 rounded-md border border-slate-300 bg-white text-slate-900 text-sm placeholder:text-slate-600 transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="code"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Code{" "}
                    <span className="text-slate-600 font-normal">
                      (optional)
                    </span>
                  </label>
                  <input
                    id="code"
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="e.g. HP001"
                    className="w-full px-3.5 py-2.5 rounded-md border border-slate-300 bg-white text-slate-900 text-sm placeholder:text-slate-600 transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pin"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    PIN{" "}
                    <span className="text-slate-600 font-normal">
                      (optional)
                    </span>
                  </label>
                  <input
                    id="pin"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={9}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 9))}
                    placeholder="User ID on the K40"
                    className="w-full px-3.5 py-2.5 rounded-md border border-slate-300 bg-white text-slate-900 text-sm font-mono placeholder:text-slate-600 placeholder:font-sans transition-colors"
                  />
                  <p className="mt-1.5 text-xs text-slate-500">
                    Leave blank to assign the next PIN. Enter the user ID already on the K40 to keep that fingerprint.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <span
                      id="enrolled-label"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Enrolled
                    </span>
                    <p className="mt-1 text-xs text-slate-500">
                      Default is No. Yes saves this prefect as enrolled.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enrolled}
                    aria-labelledby="enrolled-label"
                    onClick={() => setEnrolled((value) => !value)}
                    className={`relative inline-flex h-11 w-[5.5rem] shrink-0 items-center rounded-full border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${
                      enrolled
                        ? "bg-brand-700 border-brand-700"
                        : "bg-slate-200 border-slate-300"
                    }`}
                  >
                    <span
                      className={`pointer-events-none absolute text-[11px] font-semibold ${
                        enrolled ? "left-3 text-white" : "right-3 text-slate-600"
                      }`}
                    >
                      {enrolled ? "Yes" : "No"}
                    </span>
                    <span
                      className={`pointer-events-none inline-block h-8 w-8 rounded-full bg-white shadow-sm transition-transform ${
                        enrolled ? "translate-x-[3.25rem]" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !name.trim() || !prefectClass.trim()}
                  className="w-full px-4 py-2.5 rounded-md min-h-11 bg-brand-700 text-white font-semibold hover:bg-brand-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {submitting ? (
                    <span className="flex items-center justify-center gap-2">
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Creating...
                    </span>
                  ) : (
                    "Create Prefect"
                  )}
                </button>
              </form>
            </div>

            {/* Info box */}
            <div className="mt-6 bg-brand-50 border border-brand-200 rounded-lg p-5">
              <h3 className="font-semibold text-brand-900 text-sm mb-2">
                How device registration works
              </h3>
              <ol className="text-sm text-brand-800 space-y-1.5 list-decimal list-inside">
                <li>
                  Create the prefect above. Leave PIN blank to assign the next
                  number, or enter the user ID already on the K40. Set Enrolled
                  to Yes to save them as enrolled straight away.
                </li>
                <li>
                  Click{" "}
                  <strong>&quot;Register Fingerprint on Device&quot;</strong> to
                  queue the command.
                </li>
                <li>
                  The K40 Pro picks up the command on its next poll and prompts
                  for fingerprint enrollment.
                </li>
                <li>
                  The prefect places their finger on the reader to complete
                  enrollment.
                </li>
                <li>
                  If Enrolled was left on No, the prefect is marked{" "}
                  <strong>enrolled</strong> only after the device confirms the
                  fingerprint was actually stored.
                </li>
              </ol>
            </div>
          </div>

          {/* Right: Existing prefects list */}
          <div>
            <div className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100">
                <h2 className="font-semibold text-slate-800">
                  Registered Prefects{" "}
                  <span className="text-slate-600 font-normal">
                    ({prefects.length})
                  </span>
                </h2>
              </div>

              {loadingList ? (
                <div className="p-8 text-center">
                  <div className="w-6 h-6 border-2 border-slate-800 border-t-transparent rounded-full animate-spin mx-auto" />
                </div>
              ) : prefects.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-600">
                  No prefects registered yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {prefects.map((p) => (
                    <div
                      key={p.id}
                      className="px-6 py-4 flex items-center justify-between hover:bg-slate-50/50 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 bg-slate-100 rounded-full flex items-center justify-center text-slate-600 text-xs font-semibold">
                          {p.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-sm font-medium text-slate-800">
                            {p.name}
                          </p>
                          <p className="text-xs text-slate-600">
                            {p.class && (
                              <span className="mr-2 font-medium text-slate-500">
                                {p.class}
                              </span>
                            )}
                            {p.code && (
                              <span className="mr-2 font-mono">{p.code}</span>
                            )}
                            PIN: <span className="font-mono">{p.pin}</span>
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {p.registered ? (
                          <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-1 rounded-full font-medium">
                            On device
                          </span>
                        ) : (
                          <button
                            onClick={() => handleRegisterDevice(p.id)}
                            disabled={registering}
                            className="text-xs bg-white text-slate-700 border border-slate-300 px-2.5 py-1 rounded-full font-medium hover:bg-slate-50 transition-colors disabled:opacity-50"
                          >
                            Register
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(p.id)}
                          disabled={deletingId === p.id}
                          aria-label={`Delete ${p.name}`}
                          className="min-h-11 inline-flex items-center px-3 rounded-md text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 transition-colors disabled:opacity-50"
                        >
                          {deletingId === p.id ? "..." : "Delete"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
