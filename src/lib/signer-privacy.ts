import { buildPublicSupportLink, type PublicSupportLink } from "./legal.ts";
import {
  hasBlobCredentials,
  resolveStorageDriver,
  type StorageDriver,
} from "./services/storage/driver.ts";
import type { ResolvedSettings } from "./settings.ts";
import { isHostedMode, readEnv, type EnvSource } from "./utils/env.ts";

// Built-in GDPR Article 13 notice for signers on a non-hosted install when
// the organization has not linked its own privacy policy. The processor copy
// follows the instance's actual hosting and file storage instead of assuming
// every install runs on Vercel and Vercel Blob.

const DEFAULT_ORGANIZATION_SUBJECT =
  "L'organizzazione che gestisce questo sito";
const DEFAULT_ORGANIZATION_OBJECT = "l'organizzazione che gestisce questo sito";

const EEA_TRANSFER_CLAUSE =
  "se i dati escono dallo Spazio economico europeo, sono protetti dall'EU-US Data Privacy Framework o da clausole contrattuali standard.";

// Italian joins "di"/"a" with the article of the unnamed organization
// ("dell'", "all'"), so these phrases are written out whole.
function onBehalfOf(namedOrganization: string | null): string {
  return namedOrganization
    ? `per conto di ${namedOrganization}`
    : "per conto dell'organizzazione che gestisce questo sito";
}

function toOrganization(namedOrganization: string | null): string {
  return namedOrganization
    ? `a ${namedOrganization}`
    : "all'organizzazione che gestisce questo sito";
}

export type SignerPrivacyHosting = "self-hosted" | "vercel";

export type SignerPrivacyDeployment = {
  hosting: SignerPrivacyHosting;
  storage: StorageDriver;
};

export type SignerPrivacySettings = Pick<
  ResolvedSettings,
  | "hosted"
  | "organizationName"
  | "privacyUrl"
  | "retentionDays"
  | "supportAddress"
>;

export type SignerPrivacyNotice = {
  contact: PublicSupportLink | null;
  deployment: SignerPrivacyDeployment;
  description: string;
  organizationObject: string;
  organizationSubject: string;
  processors: string;
  retention: string;
  rights: string;
};

export type SignerPrivacyPageResolution =
  | { destination: string; kind: "redirect" }
  | { kind: "notice"; notice: SignerPrivacyNotice };

function resolveStorageForNotice(
  env: EnvSource,
  onVercel: boolean,
): StorageDriver {
  try {
    return resolveStorageDriver(env);
  } catch {
    // An unrecognized STORAGE_DRIVER should not stop the privacy notice from
    // rendering; fall back to the same detection rule as driver.ts.
    return hasBlobCredentials(env) || onVercel ? "blob" : "local";
  }
}

/** How this deployment hosts the app and stores uploaded documents. */
export function resolveSignerPrivacyDeployment(
  env: EnvSource = process.env,
): SignerPrivacyDeployment {
  const onVercel = readEnv(env, "VERCEL") === "1";

  return {
    hosting: onVercel ? "vercel" : "self-hosted",
    storage: resolveStorageForNotice(env, onVercel),
  };
}

/**
 * The "Who else handles it" paragraph for the built-in signer privacy notice,
 * naming Vercel and Vercel Blob only when this deployment actually uses them.
 */
export function buildSignerPrivacyProcessorsText(
  organizationName: string | null | undefined,
  deployment: SignerPrivacyDeployment,
): string {
  const namedOrganization = organizationName?.trim() || null;
  const intro =
    "Le altre parti del documento vedono il tuo nome, la tua email e la tua firma.";

  if (deployment.hosting === "vercel") {
    const storagePhrase =
      deployment.storage === "blob"
        ? "l'archiviazione dei file (Vercel Blob)"
        : "l'archiviazione dei file configurata per il sito";

    return `${intro} I servizi che fanno funzionare questo sito trattano i tuoi dati ${onBehalfOf(namedOrganization)}: il provider di hosting (Vercel), il provider del database (ad esempio Neon), ${storagePhrase} e il provider email (Resend). Alcuni hanno sede negli Stati Uniti; ${EEA_TRANSFER_CLAUSE}`;
  }

  const hostClause = namedOrganization
    ? `${namedOrganization} ospita questo sito`
    : `${DEFAULT_ORGANIZATION_SUBJECT} lo ospita`;
  const processorTarget = namedOrganization
    ? `per conto di ${namedOrganization}`
    : "per suo conto";

  if (deployment.storage === "blob") {
    return `${intro} ${hostClause} insieme al relativo database. Gli eventuali provider di hosting o di database utilizzati, l'archiviazione dei file (Vercel Blob) e il provider email (Resend) trattano i tuoi dati ${processorTarget}. Alcuni hanno sede negli Stati Uniti; ${EEA_TRANSFER_CLAUSE}`;
  }

  return `${intro} ${hostClause} e conserva i documenti su un proprio spazio di archiviazione insieme al relativo database. Gli eventuali provider di hosting o di database utilizzati e il provider email (Resend), quando vengono inviate email, trattano i tuoi dati ${processorTarget}. Se uno di questi servizi ha sede negli Stati Uniti e ${EEA_TRANSFER_CLAUSE.slice("se ".length)}`;
}

/** Builds the text and links for the built-in signer privacy notice. */
export function buildSignerPrivacyNotice(
  settings: Pick<
    SignerPrivacySettings,
    "organizationName" | "retentionDays" | "supportAddress"
  >,
  env: EnvSource = process.env,
): SignerPrivacyNotice {
  const namedOrganization = settings.organizationName?.trim() || null;
  const organizationSubject = namedOrganization ?? DEFAULT_ORGANIZATION_SUBJECT;
  const organizationObject = namedOrganization ?? DEFAULT_ORGANIZATION_OBJECT;
  const deployment = resolveSignerPrivacyDeployment(env);
  const retention = settings.retentionDays
    ? `I documenti completati e i relativi registri di controllo vengono eliminati ${String(settings.retentionDays)} giorni dopo il completamento.`
    : "I documenti completati e i relativi registri di controllo vengono conservati finché l'organizzazione non li elimina, perché costituiscono la prova di un accordo e per legge molti devono essere conservati per anni.";

  return {
    contact: buildPublicSupportLink(settings.supportAddress),
    deployment,
    description: `${organizationSubject} usa questo sito per inviare documenti da firmare elettronicamente. Questa informativa spiega quali dati vengono raccolti su di te quando firmi, perché e cosa puoi fare al riguardo.`,
    organizationObject,
    organizationSubject,
    processors: buildSignerPrivacyProcessorsText(namedOrganization, deployment),
    retention,
    rights: `Puoi chiedere ${toOrganization(namedOrganization)} una copia dei tuoi dati, la loro rettifica, la limitazione del loro utilizzo o la cancellazione, oppure puoi opporti al loro utilizzo. Un documento firmato può essere conservato nonostante una richiesta di cancellazione finché è necessario come prova o per obbligo di legge (articolo 17, paragrafo 3, del GDPR). Puoi anche presentare un reclamo all'autorità per la protezione dei dati del luogo in cui vivi o lavori.`,
  };
}

/**
 * Resolves `/signer-privacy`: hosted installs use `/privacy`, organizations
 * with a published policy redirect there, and everyone else gets the built-in
 * notice tailored to this deployment.
 */
export function resolveSignerPrivacyPage(
  settings: SignerPrivacySettings,
  env: EnvSource = process.env,
): SignerPrivacyPageResolution {
  if (isHostedMode(env) || settings.hosted) {
    return { destination: "/privacy", kind: "redirect" };
  }

  const customPrivacyUrl = settings.privacyUrl?.trim();

  if (customPrivacyUrl) {
    return { destination: customPrivacyUrl, kind: "redirect" };
  }

  return {
    kind: "notice",
    notice: buildSignerPrivacyNotice(settings, env),
  };
}
