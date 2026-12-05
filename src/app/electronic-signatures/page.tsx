import type { Metadata } from "next";
import { connection } from "next/server";

import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { buildBranding } from "@/lib/branding";
import {
  EU_LIMITS,
  PERMITTED_USE_VERSION,
  US_EXCLUDED_DOCUMENTS,
  WHAT_IT_IS,
  WHAT_IT_IS_NOT,
} from "@/lib/permitted-uses";
import { getBranding, resolveSettings } from "@/lib/settings";

export const metadata: Metadata = {
  description:
    "Quali documenti si possono firmare qui e di che tipo di firma elettronica si tratta.",
  title: "Firme elettroniche: a cosa serve",
};

function List({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-2 pl-6">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

async function loadProductName(): Promise<string> {
  try {
    return (await getBranding()).productName;
  } catch {
    return buildBranding(resolveSettings(null)).productName;
  }
}

// On every install, hosted or not: senders confirm this list before each
// send, and signers can read it.
export default async function ElectronicSignaturesPage() {
  await connection();

  const productName = await loadProductName();

  return (
    <PublicDocumentShell
      description={`${productName} utilizza SignuDoc per raccogliere firme elettroniche. Questa pagina indica per quali documenti è pensato e per quali no.`}
      lastUpdated={PERMITTED_USE_VERSION}
      title="A cosa serve"
    >
      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          {WHAT_IT_IS.heading}
        </h2>
        <List items={WHAT_IT_IS.items} />
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          {WHAT_IT_IS_NOT.heading}
        </h2>
        <List items={WHAT_IT_IS_NOT.items} />
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Non inviare questi documenti (Stati Uniti)
        </h2>
        <p>
          L&apos;ESIGN Act federale (15 U.S.C. 7003) e l&apos;Uniform Electronic
          Transactions Act adottato dagli stati li escludono, quindi una firma
          elettronica potrebbe non renderli validi:
        </p>
        <List items={US_EXCLUDED_DOCUMENTS} />
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Attenzione a questi (Unione Europea)
        </h2>
        <p>
          Il regolamento eIDAS consente agli stati membri di decidere quali
          documenti richiedono una forma più forte. Di solito è il caso di
          questi:
        </p>
        <List items={EU_LIMITS} />
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Chi decide
        </h2>
        <p>
          {productName} gestisce questo sito e decide per cosa può essere
          utilizzato. Prima di ogni invio, il mittente conferma che il documento
          non rientra in nessuno dei tipi elencati qui. Questa pagina contiene
          informazioni generali e non costituisce consulenza legale.
        </p>
      </section>
    </PublicDocumentShell>
  );
}
