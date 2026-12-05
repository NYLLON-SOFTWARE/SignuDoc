export const PUBLIC_COPYRIGHT_YEAR = 2026;

export const publicLegalLinks = [
  {
    href: "/terms",
    longLabel: "Termini di servizio",
    shortLabel: "Termini",
  },
  {
    href: "/privacy",
    longLabel: "Informativa sulla privacy",
    shortLabel: "Privacy",
  },
  {
    href: "/contact",
    longLabel: "Contatti",
    shortLabel: "Contatti",
  },
] as const;

export const publicFooterLinks = [
  publicLegalLinks[0],
  publicLegalLinks[1],
  {
    href: "/accessibility",
    longLabel: "Dichiarazione di accessibilità",
    shortLabel: "Accessibilità",
  },
  publicLegalLinks[2],
] as const;

export type PublicSupportLink = {
  /** The bare email address shown in text, e.g. "support@example.com". */
  address: string;
  /** The `mailto:` target, stripped of any RFC 5322 display name. */
  href: string;
};

export type LegalInlinePart =
  | { text: string; type: "text" }
  | { address: string; href: string; type: "email" }
  | { href: "/contact"; label: string; type: "contact" };

export type LegalContactPassage =
  | "accessibility_assistance"
  | "accessibility_feedback"
  | "privacy_contact"
  | "privacy_rights"
  | "terms_closure"
  | "terms_contact";

const CONTACT_PAGE_LINK: LegalInlinePart = {
  href: "/contact",
  label: "Contatti",
  type: "contact",
};

/**
 * Turns a configured support address (bare email or "Name <email>") into a
 * safe display string and `mailto:` href, or null when unset or invalid.
 */
export function buildPublicSupportLink(
  supportAddress: string | null | undefined,
): PublicSupportLink | null {
  const trimmed = supportAddress?.trim();

  if (!trimmed) {
    return null;
  }

  const angleMatch = /<([^<>]+)>\s*$/.exec(trimmed);
  const bareAddress = (angleMatch?.[1] ?? trimmed).trim();

  if (!bareAddress || !bareAddress.includes("@") || /\s/.test(bareAddress)) {
    return null;
  }

  return {
    address: bareAddress,
    href: `mailto:${bareAddress}`,
  };
}

/**
 * Builds the contact sentences for the hosted legal pages. When no support
 * address is configured yet (for example on a fresh hosted install before
 * setup finishes), every passage points to the Contact page instead of
 * failing or rendering a broken mailto link.
 */
export function buildLegalContactParts(
  passage: LegalContactPassage,
  supportAddress: string | null | undefined,
): LegalInlinePart[] {
  const email = buildPublicSupportLink(supportAddress);
  const emailPart: LegalInlinePart | null = email
    ? { address: email.address, href: email.href, type: "email" }
    : null;

  switch (passage) {
    case "privacy_rights":
      return emailPart
        ? [
            {
              text: "Per richiedere l'accesso, la rettifica, la cancellazione dei dati o la chiusura dell'account, scrivi a ",
              type: "text",
            },
            emailPart,
            {
              text: " oppure usa la procedura di richiesta di chiusura dell'account nell'app, se disponibile.",
              type: "text",
            },
          ]
        : [
            {
              text: "Per richiedere l'accesso, la rettifica, la cancellazione dei dati o la chiusura dell'account, invia una richiesta tramite la pagina ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            {
              text: " oppure usa la procedura di richiesta di chiusura dell'account nell'app, se disponibile.",
              type: "text",
            },
          ];

    case "privacy_contact":
      return emailPart
        ? [
            {
              text: "Domande, richieste e reclami relativi alla privacy possono essere inviati a ",
              type: "text",
            },
            emailPart,
            { text: " oppure tramite la pagina ", type: "text" },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ]
        : [
            {
              text: "Domande, richieste e reclami relativi alla privacy possono essere inviati tramite la pagina ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ];

    case "terms_closure":
      return emailPart
        ? [
            {
              text: "Le richieste di chiusura dell'account possono essere inviate dalla pagina delle impostazioni oppure scrivendo a ",
              type: "text",
            },
            emailPart,
            { text: ".", type: "text" },
          ]
        : [
            {
              text: "Le richieste di chiusura dell'account possono essere inviate dalla pagina delle impostazioni oppure tramite la pagina ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ];

    case "terms_contact":
      return emailPart
        ? [
            {
              text: "Le domande su questi Termini possono essere inviate a ",
              type: "text",
            },
            emailPart,
            { text: " oppure tramite la pagina ", type: "text" },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ]
        : [
            {
              text: "Le domande su questi Termini possono essere inviate tramite la pagina ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ];

    case "accessibility_assistance":
      return emailPart
        ? [
            {
              text: "Se hai bisogno di aiuto per creare, inviare, rivedere o firmare un documento, scrivi a ",
              type: "text",
            },
            emailPart,
            { text: ".", type: "text" },
          ]
        : [
            {
              text: "Se hai bisogno di aiuto per creare, inviare, rivedere o firmare un documento, contattaci tramite la pagina ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ];

    case "accessibility_feedback":
      return emailPart
        ? [
            {
              text: "Le segnalazioni sull'accessibilità ci aiutano a dare priorità agli interventi giusti. Se incontri un ostacolo, scrivi a ",
              type: "text",
            },
            emailPart,
            { text: " oppure usa la pagina ", type: "text" },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ]
        : [
            {
              text: "Le segnalazioni sull'accessibilità ci aiutano a dare priorità agli interventi giusti. Se incontri un ostacolo, usa la pagina ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ];
  }
}

export function formatLegalInlineParts(
  parts: readonly LegalInlinePart[],
): string {
  return parts
    .map((part) => {
      switch (part.type) {
        case "text":
          return part.text;
        case "email":
          return part.address;
        case "contact":
          return part.label;
      }
    })
    .join("");
}
