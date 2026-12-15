/**
 * Deterministic, local message drafting. This module does not send messages,
 * call an API, store customer data, or establish consent/template approval.
 * The caller must separately authorize and validate any eventual delivery.
 */

export type DraftLocale = "ar" | "fr" | "en";
export type DraftScenario =
  | "order_confirmation"
  | "preparing"
  | "shipped"
  | "out_for_delivery"
  | "delivery_issue"
  | "delivered"
  | "abandoned_cart"
  | "promotion"
  | "partner_followup";

export type DraftFieldKey =
  | "recipientName"
  | "orderNumber"
  | "productName"
  | "amount"
  | "currency"
  | "trackingUrl"
  | "checkoutUrl"
  | "offerDetails"
  | "partnerCompany"
  | "permitNumber"
  | "notes";

export type DraftFields = Partial<Record<DraftFieldKey, string>>;
type LocalizedLabel = Record<DraftLocale, string>;

export const DRAFT_LOCALES: ReadonlyArray<{ id: DraftLocale; label: string }> = [
  { id: "ar", label: "العربية المصرية" },
  { id: "fr", label: "Français" },
  { id: "en", label: "English" },
];

export const DRAFT_CURRENCIES = ["EGP", "EUR", "USD", "TND", "SAR", "QAR", "AED", "KWD"] as const;
export const WHATSAPP_DRAFT_MAX_LENGTH = 4096;

export const DRAFT_FIELD_LABELS: Record<DraftFieldKey, LocalizedLabel> = {
  recipientName: { ar: "اسم العميل", fr: "Prénom du destinataire", en: "Recipient name" },
  orderNumber: { ar: "رقم الطلب", fr: "Numéro de commande", en: "Order number" },
  productName: { ar: "اسم المنتج", fr: "Nom du produit", en: "Product name" },
  amount: { ar: "المبلغ", fr: "Montant", en: "Amount" },
  currency: { ar: "العملة", fr: "Devise", en: "Currency" },
  trackingUrl: { ar: "رابط تتبع الشحنة", fr: "Lien de suivi", en: "Tracking link" },
  checkoutUrl: { ar: "رابط الطلب", fr: "Lien de commande", en: "Checkout link" },
  offerDetails: { ar: "تفاصيل العرض", fr: "Détails de l’offre", en: "Offer details" },
  partnerCompany: { ar: "اسم الشركة", fr: "Entreprise partenaire", en: "Partner company" },
  permitNumber: { ar: "رقم ترخيص NFSA", fr: "Numéro de permis NFSA", en: "NFSA permit number" },
  notes: { ar: "ملاحظات", fr: "Notes", en: "Notes" },
};

export interface DraftScenarioDefinition {
  id: DraftScenario;
  label: LocalizedLabel;
  /** Editorial classification only; this is not Meta template approval. */
  marketing: boolean;
  required: readonly DraftFieldKey[];
  fields: readonly DraftFieldKey[];
}

export const DRAFT_SCENARIOS: readonly DraftScenarioDefinition[] = [
  {
    id: "order_confirmation",
    label: { ar: "تأكيد الطلب", fr: "Confirmation de commande", en: "Order confirmation" },
    marketing: false,
    required: ["orderNumber", "productName", "amount"],
    fields: ["recipientName", "orderNumber", "productName", "amount", "currency", "notes"],
  },
  {
    id: "preparing",
    label: { ar: "تجهيز الطلب", fr: "Préparation de la commande", en: "Preparing the order" },
    marketing: false,
    required: ["orderNumber"],
    fields: ["recipientName", "orderNumber", "productName", "notes"],
  },
  {
    id: "shipped",
    label: { ar: "شحن الطلب", fr: "Commande expédiée", en: "Order shipped" },
    marketing: false,
    required: ["orderNumber", "trackingUrl"],
    fields: ["recipientName", "orderNumber", "productName", "trackingUrl", "notes"],
  },
  {
    id: "out_for_delivery",
    label: { ar: "الطلب خرج للتوصيل", fr: "En cours de livraison", en: "Out for delivery" },
    marketing: false,
    required: ["orderNumber"],
    fields: ["recipientName", "orderNumber", "productName", "trackingUrl", "notes"],
  },
  {
    id: "delivery_issue",
    label: { ar: "مشكلة في التوصيل", fr: "Difficulté de livraison", en: "Delivery issue" },
    marketing: false,
    required: ["orderNumber"],
    fields: ["recipientName", "orderNumber", "trackingUrl", "notes"],
  },
  {
    id: "delivered",
    label: { ar: "تم التوصيل", fr: "Commande livrée", en: "Order delivered" },
    marketing: false,
    required: ["orderNumber"],
    fields: ["recipientName", "orderNumber", "productName", "notes"],
  },
  {
    id: "abandoned_cart",
    label: { ar: "تذكير بالسلة", fr: "Rappel de panier", en: "Cart reminder" },
    marketing: true,
    required: ["productName", "checkoutUrl"],
    fields: ["recipientName", "productName", "checkoutUrl", "notes"],
  },
  {
    id: "promotion",
    label: { ar: "عرض تسويقي", fr: "Offre commerciale", en: "Promotional offer" },
    marketing: true,
    required: ["productName", "offerDetails", "permitNumber"],
    fields: ["recipientName", "productName", "offerDetails", "checkoutUrl", "permitNumber", "notes"],
  },
  {
    id: "partner_followup",
    label: { ar: "متابعة مع شريك", fr: "Suivi d’un partenaire", en: "Partner follow-up" },
    marketing: false,
    required: ["partnerCompany"],
    fields: ["recipientName", "partnerCompany", "notes"],
  },
];

export class DraftValidationError extends Error {
  field?: DraftFieldKey | "scenario" | "locale" | "fields";

  constructor(message: string, field?: DraftFieldKey | "scenario" | "locale" | "fields") {
    super(message);
    this.name = "DraftValidationError";
    this.field = field;
  }
}

/** Convert Arabic, Persian and full-width digits to Western digits. */
export function normalizeDigits(value: string): string {
  if (typeof value !== "string") throw new DraftValidationError("A text value is required.");
  return value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[０-９]/g, (digit) => String(digit.charCodeAt(0) - 0xff10));
}

/**
 * Validate a public HTTPS link without resolving or fetching it. DNS ownership
 * and final redirect destinations cannot be established by a local draft tool.
 * Local hosts, IP literals, credentials, nonstandard ports and control bytes
 * are rejected. No network request is made.
 */
export function sanitizeWhatsAppUrl(value: string, field: DraftFieldKey = "trackingUrl"): string {
  if (typeof value !== "string") throw new DraftValidationError("A valid HTTPS link is required.", field);
  const input = value.trim();
  if (
    !input ||
    !/^https:\/\/[^/]/i.test(input) ||
    /[\s\\\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(input) ||
    /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(input)
  ) {
    throw new DraftValidationError("Use a complete HTTPS link without spaces or control characters.", field);
  }

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new DraftValidationError("Use a complete HTTPS link.", field);
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const labels = hostname.split(".");
  const isIp = hostname.includes(":") || /^\d+(?:\.\d+){3}$/.test(hostname);
  const isLocal = /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid|onion)$/.test(hostname);
  const isDomain =
    labels.length >= 2 &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) &&
    /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(labels[labels.length - 1]);

  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    (url.port !== "" && url.port !== "443") ||
    isIp ||
    isLocal ||
    !isDomain
  ) {
    throw new DraftValidationError("Use a public HTTPS domain without credentials or a custom port.", field);
  }

  // Return the original, validated link: never rewrite signed/tracking paths.
  return input;
}

const COPY = {
  ar: {
    greeting: (name?: string) => (name ? `أهلا ${name} 👋` : "أهلا بيك 👋"),
    product: "المنتج",
    total: "إجمالي الطلب",
    tracking: "تتبع الشحنة",
    checkout: "تفاصيل الطلب",
    notes: "ملاحظات",
    permit: "رقم ترخيص NFSA",
    stop: "لإيقاف الرسائل التسويقية، ابعت STOP.",
    signature: "فريق Herbal Vitaly\nhttps://herbalvitaly.com",
  },
  fr: {
    greeting: (name?: string) => (name ? `Bonjour ${name} 👋` : "Bonjour 👋"),
    product: "Produit",
    total: "Total de la commande",
    tracking: "Suivre le colis",
    checkout: "Détails de la commande",
    notes: "Notes",
    permit: "Numéro de permis NFSA",
    stop: "Pour ne plus recevoir de messages commerciaux, répondez STOP.",
    signature: "L’équipe Herbal Vitaly\nhttps://herbalvitaly.com",
  },
  en: {
    greeting: (name?: string) => (name ? `Hello ${name} 👋` : "Hello 👋"),
    product: "Product",
    total: "Order total",
    tracking: "Track your parcel",
    checkout: "Order details",
    notes: "Notes",
    permit: "NFSA permit number",
    stop: "To stop receiving marketing messages, reply STOP.",
    signature: "The Herbal Vitaly team\nhttps://herbalvitaly.com",
  },
} as const;

export interface WhatsAppDraft {
  text: string;
  missing: string[];
  marketing: boolean;
}

export function generateWhatsAppDraft(input: {
  scenario: DraftScenario;
  locale: DraftLocale;
  fields?: DraftFields;
}): WhatsAppDraft {
  if (!input || typeof input !== "object") throw new DraftValidationError("Draft options are required.");
  if (!DRAFT_LOCALES.some((item) => item.id === input.locale)) {
    throw new DraftValidationError("Unsupported draft language.", "locale");
  }
  const scenario = DRAFT_SCENARIOS.find((item) => item.id === input.scenario);
  if (!scenario) throw new DraftValidationError("Unsupported draft scenario.", "scenario");

  const rawFields = input.fields ?? {};
  if (typeof rawFields !== "object" || Array.isArray(rawFields)) {
    throw new DraftValidationError("Draft fields must be an object of text values.", "fields");
  }
  const fields: DraftFields = {};
  for (const [key, value] of Object.entries(rawFields)) {
    if (!Object.prototype.hasOwnProperty.call(DRAFT_FIELD_LABELS, key)) {
      throw new DraftValidationError("Unsupported draft field.", "fields");
    }
    if (typeof value !== "string") {
      throw new DraftValidationError("Draft field values must be text.", key as DraftFieldKey);
    }
    // URLs may contain signed data: do not rewrite any part of their contents.
    if (key === "trackingUrl" || key === "checkoutUrl") {
      fields[key] = value.trim();
    } else {
      let normalized = normalizeDigits(value).replace(/\r\n?/g, "\n").trim();
      if (input.locale === "ar") normalized = normalized.replace(/[\u064b-\u065f\u0670\u06d6-\u06ed]/g, "");
      fields[key as DraftFieldKey] = normalized;
    }
  }

  // URL fields are validated only when included in the selected scenario.
  for (const key of ["trackingUrl", "checkoutUrl"] as const) {
    if (scenario.fields.includes(key) && fields[key]) {
      fields[key] = sanitizeWhatsAppUrl(fields[key]!, key);
    }
  }
  const currency = (fields.currency || "EGP").toUpperCase();
  if (!(DRAFT_CURRENCIES as readonly string[]).includes(currency)) {
    throw new DraftValidationError("Unsupported currency.", "currency");
  }

  const locale = input.locale;
  const copy = COPY[locale];
  const missing = scenario.required.filter((key) => !fields[key]);
  const required = (key: DraftFieldKey) => fields[key] || `[${DRAFT_FIELD_LABELS[key][locale]}]`;
  const lines: string[] = [copy.greeting(fields.recipientName), ""];
  const optional = (key: DraftFieldKey, label: string) => {
    if (fields[key]) lines.push(`${label}: ${fields[key]}`);
  };
  const addProduct = () => optional("productName", copy.product);
  const addTracking = () => optional("trackingUrl", copy.tracking);

  switch (scenario.id) {
    case "order_confirmation":
      lines.push(
        {
          ar: `وصلنا طلبك رقم ${required("orderNumber")} 📦`,
          fr: `Nous avons reçu votre commande ${required("orderNumber")} 📦`,
          en: `We have received your order ${required("orderNumber")} 📦`,
        }[locale],
        `${copy.product}: ${required("productName")}`,
        `${copy.total}: ${required("amount")} ${currency}`,
        "",
        {
          ar: "راجع التفاصيل وابعتلنا تأكيدك. لو محتاج تعدل حاجة، رد على الرسالة.",
          fr: "Vérifiez ces détails et confirmez-nous votre commande. Pour une modification, répondez à ce message.",
          en: "Please review these details and confirm your order. Reply here if anything needs to change.",
        }[locale],
      );
      break;
    case "preparing":
      lines.push(
        {
          ar: `بنجهز طلبك رقم ${required("orderNumber")} دلوقتي 📦`,
          fr: `Votre commande ${required("orderNumber")} est en préparation 📦`,
          en: `Your order ${required("orderNumber")} is being prepared 📦`,
        }[locale],
      );
      addProduct();
      lines.push({
        ar: "لو عندك سؤال عن الطلب، رد علينا هنا.",
        fr: "Une question sur votre commande ? Répondez-nous ici.",
        en: "If you have a question about your order, reply here.",
      }[locale]);
      break;
    case "shipped":
      lines.push(
        {
          ar: `طلبك رقم ${required("orderNumber")} خرج للشحن 📦`,
          fr: `Votre commande ${required("orderNumber")} a été expédiée 📦`,
          en: `Your order ${required("orderNumber")} has been shipped 📦`,
        }[locale],
      );
      addProduct();
      lines.push(`${copy.tracking}: ${required("trackingUrl")}`);
      break;
    case "out_for_delivery":
      lines.push(
        {
          ar: `طلبك رقم ${required("orderNumber")} خرج للتوصيل 🚚`,
          fr: `Votre commande ${required("orderNumber")} est en cours de livraison 🚚`,
          en: `Your order ${required("orderNumber")} is out for delivery 🚚`,
        }[locale],
      );
      addProduct();
      lines.push({
        ar: "خلي تليفونك متاح عشان المندوب يقدر يتواصل معاك.",
        fr: "Gardez votre téléphone disponible pour permettre au livreur de vous joindre.",
        en: "Please keep your phone available so the courier can reach you.",
      }[locale]);
      addTracking();
      break;
    case "delivery_issue":
      lines.push(
        {
          ar: `حصلت مشكلة في توصيل طلبك رقم ${required("orderNumber")}.`,
          fr: `La livraison de votre commande ${required("orderNumber")} rencontre une difficulté.`,
          en: `There is an issue with the delivery of your order ${required("orderNumber")}.`,
        }[locale],
        {
          ar: "من فضلك رد علينا عشان نراجع التفاصيل ونساعدك في متابعة التوصيل.",
          fr: "Répondez-nous pour que nous puissions vérifier les détails et vous aider à suivre la livraison.",
          en: "Please reply so we can check the details and help you follow up on the delivery.",
        }[locale],
      );
      addTracking();
      break;
    case "delivered":
      lines.push(
        {
          ar: `تم توصيل طلبك رقم ${required("orderNumber")} ✅`,
          fr: `Votre commande ${required("orderNumber")} a été livrée ✅`,
          en: `Your order ${required("orderNumber")} has been delivered ✅`,
        }[locale],
      );
      addProduct();
      lines.push({
        ar: "شكرا لاختيارك Herbal Vitaly. لو عندك أي سؤال عن طلبك، رد علينا هنا.",
        fr: "Merci d’avoir choisi Herbal Vitaly. Pour toute question sur votre commande, répondez-nous ici.",
        en: "Thank you for choosing Herbal Vitaly. Reply here if you have any questions about your order.",
      }[locale]);
      break;
    case "abandoned_cart":
      lines.push(
        {
          ar: `لسه مهتم بـ ${required("productName")}؟`,
          fr: `Vous êtes toujours intéressé par ${required("productName")} ?`,
          en: `Still interested in ${required("productName")}?`,
        }[locale],
        {
          ar: "تقدر ترجع لسلتك وتراجع التفاصيل من هنا:",
          fr: "Vous pouvez retrouver votre panier et vérifier les détails ici :",
          en: "You can return to your cart and review the details here:",
        }[locale],
        required("checkoutUrl"),
      );
      break;
    case "promotion":
      lines.push(
        {
          ar: `تفاصيل العرض على ${required("productName")}:`,
          fr: `Notre offre sur ${required("productName")} :`,
          en: `Our offer on ${required("productName")}:`,
        }[locale],
        required("offerDetails"),
      );
      optional("checkoutUrl", copy.checkout);
      break;
    case "partner_followup":
      lines.push(
        {
          ar: `بنتابع معاكم بخصوص التعاون مع ${required("partnerCompany")}.`,
          fr: `Nous revenons vers vous au sujet de notre collaboration avec ${required("partnerCompany")}.`,
          en: `We are following up on our collaboration with ${required("partnerCompany")}.`,
        }[locale],
        {
          ar: "هل في أي مستجدات أو معلومات إضافية محتاجينها من Herbal Vitaly؟",
          fr: "Avez-vous des nouvelles à nous partager ou besoin d’informations complémentaires de la part de Herbal Vitaly ?",
          en: "Do you have any updates to share, or need any additional information from Herbal Vitaly?",
        }[locale],
      );
      break;
  }

  if (fields.notes) lines.push("", `${copy.notes}: ${fields.notes}`);
  if (scenario.id === "promotion") {
    lines.push("");
    lines.push(`${copy.permit}: ${required("permitNumber")}`);
    lines.push("Tax Registration No.: 761-271-945");
  }
  if (scenario.marketing) lines.push("", copy.stop);
  lines.push("", copy.signature);
  const text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { text, missing: [...missing], marketing: scenario.marketing };
}

export interface DraftReadiness {
  ready: boolean;
  placeholders: string[];
  tooLong: boolean;
  length: number;
  maxLength: number;
}

/** Editorial readiness only, never a permission to send or Meta approval. */
export function getDraftReadiness(text: string): DraftReadiness {
  if (typeof text !== "string") throw new DraftValidationError("Draft text is required.");
  const pattern = /\[[^\]\r\n]*\]|\{\{[\s\S]*?\}\}|\$\{[^}]*\}/g;
  const placeholders = Array.from(new Set(text.match(pattern) ?? []));
  if (/[\[\]]|\{\{|\}\}|\$\{/.test(text.replace(pattern, ""))) placeholders.push("[…]");
  // UTF-16 length is conservative for emoji and avoids undercounting a limit.
  const length = text.length;
  const tooLong = length > WHATSAPP_DRAFT_MAX_LENGTH;
  return {
    ready: text.trim().length > 0 && placeholders.length === 0 && !tooLong,
    placeholders,
    tooLong,
    length,
    maxLength: WHATSAPP_DRAFT_MAX_LENGTH,
  };
}
