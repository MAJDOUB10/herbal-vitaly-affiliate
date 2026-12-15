'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, FileText, Languages, MessageCircle, PenLine, RotateCcw, WandSparkles } from 'lucide-react';
import {
  DRAFT_LOCALES, DRAFT_SCENARIOS, generateWhatsAppDraft, getDraftReadiness,
  type DraftFields, type DraftFieldKey, type DraftLocale, type DraftScenario,
} from '@/lib/hv-whatsapp-drafts';

type Target = { id: string; name: string; phone: string };
type Session = {
  scenario: DraftScenario;
  locale: DraftLocale;
  fields: DraftFields;
  text: string;
  error: string;
  notice: string;
};

const FIELD_LABELS: Record<DraftFieldKey, string> = {
  recipientName: 'Nom du destinataire', orderNumber: 'Numéro de commande',
  productName: 'Produit ou contenu de la commande', amount: 'Montant à payer',
  currency: 'Devise', trackingUrl: 'Lien de suivi du colis', checkoutUrl: 'Lien de commande',
  offerDetails: 'Offre exacte et conditions', partnerCompany: 'Société du partenaire',
  notes: 'Précisions à ajouter', permitNumber: 'Numéro de permis NFSA du produit',
};
const FIELD_PLACEHOLDERS: Partial<Record<DraftFieldKey, string>> = {
  recipientName: 'Nom ou prénom', orderNumber: 'Référence réelle de la commande',
  productName: 'Nom exact du produit', amount: 'Montant réel, livraison comprise si applicable',
  trackingUrl: 'https://…', checkoutUrl: 'https://…',
  offerDetails: 'Prix, quantité, validité et conditions confirmés',
  partnerCompany: 'Nom de la société', notes: 'Informations vérifiées pour ce destinataire',
  permitNumber: 'Référence figurant sur le produit',
};
const CURRENCIES = ['EGP', 'TND', 'USD', 'EUR', 'SAR', 'QAR', 'AED', 'KWD'];
const inputClass = 'w-full rounded-xl border border-[#D6E5DC] bg-white px-3 py-2.5 text-sm text-[#244D36] outline-none transition focus:border-[#2C7850] focus:ring-2 focus:ring-[#DCEEE2]';

function initialSession(target?: Target | null): Session {
  return {
    scenario: 'order_confirmation', locale: 'ar',
    fields: { recipientName: target?.name ?? '', currency: 'EGP' },
    text: '', error: '', notice: '',
  };
}

/** Drafts stay in this admin component's memory. Nothing is stored in the shared message table. */
export default function WhatsAppDraftGenerator({ target, onUseDraft }: {
  target?: Target | null;
  onUseDraft?: (text: string, conversationId: string) => void;
}) {
  const [sessions, setSessions] = useState<Record<string, Session>>({});
  const [draftMode, setDraftMode] = useState<'free' | 'conversation'>('free');
  const previewRef = useRef<HTMLTextAreaElement>(null);
  const draftTarget = draftMode === 'conversation' ? target : null;
  const sessionKey = draftTarget?.id ?? '__standalone__';
  const activeSession = useRef(sessionKey);
  useEffect(() => { activeSession.current = sessionKey; }, [sessionKey]);
  const session = sessions[sessionKey] ?? initialSession(draftTarget);
  const scenario = DRAFT_SCENARIOS.find(item => item.id === session.scenario)!;
  const readiness = useMemo(() => getDraftReadiness(session.text), [session.text]);
  const fieldKeys = Array.from(new Set<DraftFieldKey>(['recipientName', ...scenario.fields, 'notes']));
  const isArabic = session.locale === 'ar';

  function update(updater: (previous: Session) => Session) {
    // Capture the conversation key now: a later async clipboard completion cannot change another draft.
    const key = sessionKey;
    const fallback = initialSession(draftTarget);
    setSessions(previous => ({ ...previous, [key]: updater(previous[key] ?? fallback) }));
  }

  function generate() {
    try {
      const generated = generateWhatsAppDraft({
        scenario: session.scenario, locale: session.locale, fields: session.fields,
      });
      update(previous => ({ ...previous, text: generated.text, error: '',
        notice: generated.missing.length ? 'Complétez les champs entre crochets dans le texte.' : 'Brouillon généré. Relisez et adaptez le texte ci-dessous.',
      }));
      previewRef.current?.focus();
    } catch (error) {
      update(previous => ({ ...previous, error: error instanceof Error ? error.message : 'Vérifiez les informations du message.', notice: '' }));
    }
  }

  async function copy() {
    if (!readiness.ready) return;
    const text = session.text;
    const key = sessionKey;
    try {
      await navigator.clipboard.writeText(text);
      update(previous => previous.text === text ? ({ ...previous, notice: 'Message copié. Vous pouvez le coller dans votre conversation.', error: '' }) : previous);
    } catch {
      update(previous => previous.text === text ? ({ ...previous, error: 'Copie indisponible dans ce navigateur. Sélectionnez le texte puis utilisez Ctrl/Cmd + C.', notice: '' }) : previous);
      if (activeSession.current === key && previewRef.current?.value === text) {
        previewRef.current.focus();
        previewRef.current.select();
      }
    }
  }

  return <section lang="fr" aria-labelledby="hv-wa-drafts-title" className="overflow-hidden rounded-2xl border border-[#D9E7DE] bg-white shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4EDE7] bg-[#F8FBF9] px-5 py-5 sm:px-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E0F0E5] text-[#1F6B3A]"><PenLine size={20}/></span>
        <div>
          <h2 id="hv-wa-drafts-title" className="text-lg font-bold tracking-tight text-[#1E432D]">Générateur de messages WhatsApp</h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[#617B6A]">Choisissez une étape, renseignez les informations et préparez un texte personnalisé.</p>
        </div>
      </div>
      <span className="rounded-full border border-[#CFE1D5] bg-white px-3 py-1.5 text-xs font-semibold text-[#376B48]">{DRAFT_SCENARIOS.length} scénarios · {DRAFT_LOCALES.length} langues</span>
    </div>

    <div className="grid gap-0 xl:grid-cols-[minmax(0,1.05fr)_minmax(340px,.95fr)]">
      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-[#F2F7F3] px-3 py-2.5 text-xs text-[#466C53]">
          <MessageCircle size={15}/>
          {draftTarget ? <><span>Conversation sélectionnée :</span><strong>{draftTarget.name}</strong><bdi className="text-[#6F8777]">{draftTarget.phone}</bdi></>
            : <span>Brouillon libre · vous pouvez préparer un message avant de sélectionner une conversation.</span>}
        </div>
        {target && <label htmlFor="hv-wa-draft-target" className="block text-xs font-semibold text-[#4B6B57]">Destinataire du brouillon
          <select id="hv-wa-draft-target" value={draftMode} onChange={event => setDraftMode(event.target.value as 'free' | 'conversation')} className={`${inputClass} mt-2`}>
            <option value="free">Brouillon libre</option>
            <option value="conversation">Conversation : {target.name || target.phone}</option>
          </select>
        </label>}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-[#4B6B57]" htmlFor="hv-wa-scenario">
            Objectif du message
            <select id="hv-wa-scenario" value={session.scenario} onChange={event => update(previous => ({ ...previous, scenario: event.target.value as DraftScenario, error: '', notice: 'Cliquez sur Générer pour appliquer ce scénario au texte.' }))} className={`${inputClass} mt-2`}>
              {DRAFT_SCENARIOS.map(item => <option key={item.id} value={item.id}>{item.label.fr}</option>)}
            </select>
          </label>
          <label className="block text-xs font-semibold text-[#4B6B57]" htmlFor="hv-wa-language">
            <span className="inline-flex items-center gap-1.5"><Languages size={14}/> Langue du message</span>
            <select id="hv-wa-language" value={session.locale} onChange={event => update(previous => ({ ...previous, locale: event.target.value as DraftLocale, error: '', notice: 'Cliquez sur Générer pour appliquer cette langue au texte.' }))} className={`${inputClass} mt-2`}>
              {DRAFT_LOCALES.map(locale => <option key={locale.id} value={locale.id}>{locale.label}</option>)}
            </select>
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {fieldKeys.map(key => {
            const multiline = key === 'offerDetails' || key === 'notes';
            const required = scenario.required.includes(key);
            return <label key={key} htmlFor={`hv-wa-field-${key}`} className={`block text-xs font-semibold text-[#4B6B57] ${multiline || key.endsWith('Url') ? 'sm:col-span-2' : ''}`}>
              {FIELD_LABELS[key]} {required && <span aria-label="requis" className="text-[#9C6841]">*</span>}
              {key === 'currency' ? <select id={`hv-wa-field-${key}`} value={session.fields[key] ?? 'EGP'} onChange={event => update(previous => ({ ...previous, fields: { ...previous.fields, [key]: event.target.value } }))} className={`${inputClass} mt-2`}>
                {CURRENCIES.map(currency => <option key={currency} value={currency}>{currency}</option>)}
              </select> : multiline ? <textarea id={`hv-wa-field-${key}`} value={session.fields[key] ?? ''} onChange={event => update(previous => ({ ...previous, fields: { ...previous.fields, [key]: event.target.value } }))} maxLength={600} rows={2} dir="auto" placeholder={FIELD_PLACEHOLDERS[key]} className={`${inputClass} mt-2 resize-y font-normal`}/>
                : <input id={`hv-wa-field-${key}`} value={session.fields[key] ?? ''} onChange={event => update(previous => ({ ...previous, fields: { ...previous.fields, [key]: event.target.value } }))} type="text" inputMode={key === 'amount' ? 'decimal' : key.endsWith('Url') ? 'url' : 'text'} maxLength={key.endsWith('Url') ? 600 : 160} dir={key.endsWith('Url') || key === 'amount' || key === 'orderNumber' || key === 'permitNumber' ? 'ltr' : 'auto'} placeholder={FIELD_PLACEHOLDERS[key]} className={`${inputClass} mt-2 font-normal`}/>}
              {key === 'amount' && <span className="mt-1.5 block font-normal text-[#7A8C80]">Utilisez le total confirmé pour cette commande.</span>}
            </label>;
          })}
        </div>
        {scenario.marketing && <p className="rounded-xl border border-[#E7DDC6] bg-[#FFFCF5] px-3 py-2.5 text-xs leading-5 text-[#7B6545]">Message commercial : utilisez une offre vérifiée et réservez l’envoi aux contacts ayant accepté ces communications. Le texte comprend une option de désinscription.</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={generate} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#1F6B3A] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#17552F] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F6B3A]"><WandSparkles size={16}/>Générer le brouillon</button>
          <span className="text-xs leading-5 text-[#788D7E]">Modèles personnalisés avec vos informations.</span>
        </div>
      </div>

      <div className="flex min-w-0 flex-col border-t border-[#E2EBE5] bg-[#F1F6F2] p-5 sm:p-6 xl:border-l xl:border-t-0">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#31563D]"><FileText size={16}/>Aperçu modifiable</h3>
          <span className={`text-xs font-medium ${readiness.tooLong ? 'text-rose-700' : 'text-[#738778]'}`}>{readiness.length} / {readiness.maxLength}</span>
        </div>
        <div className="flex min-h-[330px] flex-1 flex-col overflow-hidden rounded-2xl border border-[#D5E4D9] bg-white shadow-sm">
          <div className="flex items-center gap-3 border-b border-[#E1EBE4] bg-[#E7F2E9] px-4 py-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1F6B3A] text-[11px] font-bold text-white">HV</span>
            <div><p className="text-sm font-bold text-[#244E32]">Herbal Vitaly</p><p className="text-[11px] text-[#6F8777]">Brouillon à relire</p></div>
          </div>
          <label className="sr-only" htmlFor="hv-wa-generated-text">Texte du message généré</label>
          <textarea id="hv-wa-generated-text" ref={previewRef} value={session.text} onChange={event => update(previous => ({ ...previous, text: event.target.value, error: '', notice: '' }))} lang={session.locale === 'ar' ? 'ar-EG' : session.locale} dir={isArabic ? 'rtl' : 'ltr'} rows={13} maxLength={4096} placeholder={isArabic ? 'الرسالة هتظهر هنا بعد ما تضغط على زر إنشاء المسودة.' : 'Le message apparaîtra ici après génération.'} className="min-h-[280px] w-full flex-1 resize-y bg-white p-4 text-sm leading-7 text-[#244B34] outline-none focus:ring-2 focus:ring-inset focus:ring-[#C9E0D0]"/>
        </div>
        {session.error && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-800">{session.error}</p>}
        {session.notice && <p role="status" className="mt-3 text-xs leading-5 text-[#4C7358]">{session.notice}</p>}
        {session.text && !readiness.ready && <p className="mt-3 text-xs leading-5 text-[#8A6537]">{readiness.tooLong ? 'Raccourcissez le message à 4096 caractères maximum.' : readiness.placeholders.length ? 'Renseignez tous les champs entre crochets avant de copier ou d’insérer le message.' : 'Ajoutez le texte du message.'}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => void copy()} disabled={!readiness.ready} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#BBD4C3] bg-white px-4 py-2 text-sm font-bold text-[#275F3B] hover:bg-[#F7FBF8] disabled:cursor-not-allowed disabled:opacity-40"><Copy size={15}/>Copier le message</button>
          {draftTarget && onUseDraft && <button type="button" onClick={() => { if (readiness.ready) onUseDraft(session.text, draftTarget.id); }} disabled={!readiness.ready} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#DCECE1] px-4 py-2 text-sm font-bold text-[#275F3B] hover:bg-[#D0E5D7] disabled:cursor-not-allowed disabled:opacity-40"><Check size={15}/>Insérer dans la réponse</button>}
          <button type="button" onClick={() => update(() => initialSession(draftTarget))} className="ml-auto inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2 py-2 text-xs text-[#7B8C80] hover:bg-[#E5EEE7]" aria-label="Effacer le brouillon de ce destinataire"><RotateCcw size={14}/>Effacer</button>
        </div>
        <p className="mt-3 text-[11px] leading-5 text-[#738878]">{draftTarget ? 'L’insertion prépare la réponse à la conversation sélectionnée. L’envoi se fait depuis le bouton d’envoi de la boîte de réception.' : 'Vous pouvez copier le texte dès qu’il est complet. Choisissez la conversation comme destinataire du brouillon pour y préparer une réponse.'} Les brouillons restent dans cet onglet jusqu’à sa fermeture ou son actualisation.</p>
      </div>
    </div>
  </section>;
}
