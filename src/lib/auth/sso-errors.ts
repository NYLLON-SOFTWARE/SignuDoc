// Error messages for single sign-on redirects back to /login?error=<code>.
// Kept free of server-only imports so both client components and unit tests
// can use it directly.

export type PasswordSignInMode = "fallback" | "off" | "on";

/** What the sign-in page says for an ?error= the provider callback sent. */
export function describeSsoError(
  code: string,
  options?: { passwordSignIn?: PasswordSignInMode },
): string {
  switch (code) {
    case "signup_closed":
    case "signup_domain_not_allowed":
      return "Questo indirizzo non ha un account qui e le regole di registrazione di questo sito non consentono di crearne uno. Rivolgiti a un amministratore.";
    case "access_denied":
      return "Accesso annullato.";
    case "email_not_found":
      return "Il tuo provider di identità non ha condiviso un indirizzo email, quindi non è stato possibile farti accedere. Chiedi al tuo team IT di includere il claim email.";
    case "account_not_linked":
    case "unable_to_link_account":
    case "email_not_verified":
      return (options?.passwordSignIn ?? "on") === "on"
        ? "Esiste già un account con questo indirizzo e il suo indirizzo email deve essere confermato prima di poter usare il single sign-on. Apri l'email di verifica per confermare il tuo indirizzo, oppure accedi con la tua password per ricevere un nuovo link, poi riprova il single sign-on. Se il tuo indirizzo è già confermato, rivolgiti a un amministratore."
        : "Esiste già un account con questo indirizzo e il suo indirizzo email deve essere confermato prima di poter usare il single sign-on. Apri l'email di verifica per confermare il tuo indirizzo, poi riprova il single sign-on. Se il tuo indirizzo è già confermato, rivolgiti a un amministratore.";
    case "account_already_linked_to_different_user":
      return "Questo accesso è già collegato a un altro account qui. Rivolgiti a un amministratore.";
    default:
      return "Il single sign-on non è stato completato. Riprova.";
  }
}
