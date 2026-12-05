"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";

import { useBranding } from "@/components/layout/branding-provider";
import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import { PageHeader } from "@/components/shared/page-header";
import { SessionsPanel } from "@/components/settings/sessions-panel";
import { TwoFactorPanel } from "@/components/settings/two-factor-panel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  describePasswordRefusal,
  newPasswordLengthError,
  PASSWORD_TOO_SHORT_MESSAGE,
} from "@/lib/password-messages";
import { updatePasswordSchema } from "@/lib/schemas/auth";

const CLOSURE_CONFIRMATION_PHRASE = "chiudi il mio account";
const GENERIC_ERROR_MESSAGE = "Si è verificato un errore. Riprova.";

type SettingsShellProps = {
  /** Why this account cannot be closed; shown in place of the button. */
  closureBlockedReason?: string | null;
  initialProfile?: ProfileValues;
  twoFactor?: {
    enabled: boolean;
    hasPassword?: boolean;
    required: boolean;
    ssoProviderName?: string | null;
  };
};

type FeedbackTone = "error" | "success";

type FeedbackMessage = {
  message: string;
  tone: FeedbackTone;
} | null;

type ProfileValues = {
  email: string;
  fullName: string;
};

type PasswordValues = {
  currentPassword: string;
  newPassword: string;
};

type ProfileErrors = Partial<Record<keyof ProfileValues, string>>;
type PasswordErrors = Partial<Record<keyof PasswordValues, string>>;

type PendingAction = "closure" | "password" | "profile" | "reset" | null;

type ApiErrorPayload = {
  error?:
    | string
    | {
        message?: string;
      };
  fieldErrors?: Partial<Record<string, string>>;
  message?: string;
} | null;

const defaultProfileValues: ProfileValues = {
  email: "",
  fullName: "",
};

const defaultPasswordValues: PasswordValues = {
  currentPassword: "",
  newPassword: "",
};

function trimProfileValues(values: ProfileValues): ProfileValues {
  return {
    email: values.email.trim(),
    fullName: values.fullName.trim(),
  };
}

function validateProfileValues(values: ProfileValues): ProfileErrors {
  const errors: ProfileErrors = {};

  if (values.fullName.length === 0) {
    errors.fullName = "Inserisci il tuo nome completo";
  }

  if (values.email.length === 0 || !values.email.includes("@")) {
    errors.email = "Inserisci un indirizzo email valido";
  }

  return errors;
}

function validatePasswordValues(values: PasswordValues): PasswordErrors {
  const validationResult = updatePasswordSchema.safeParse(values);

  if (validationResult.success) {
    return {};
  }

  const errors: PasswordErrors = {};

  for (const issue of validationResult.error.issues) {
    const field = issue.path[0];

    if (field === "currentPassword") {
      errors.currentPassword = "Inserisci la password attuale";
    }

    if (field === "newPassword") {
      errors.newPassword =
        newPasswordLengthError(values.newPassword) ??
        PASSWORD_TOO_SHORT_MESSAGE;
    }
  }

  return errors;
}

async function readApiPayload(response: Response): Promise<ApiErrorPayload> {
  return (await response.json().catch(() => null)) as ApiErrorPayload;
}

function extractApiErrorMessage(payload: ApiErrorPayload): string {
  if (!payload) {
    return GENERIC_ERROR_MESSAGE;
  }

  if (typeof payload.error === "string" && payload.error.trim()) {
    return payload.error;
  }

  if (
    payload.error &&
    typeof payload.error === "object" &&
    typeof payload.error.message === "string" &&
    payload.error.message.trim()
  ) {
    return payload.error.message;
  }

  if (typeof payload.message === "string" && payload.message.trim()) {
    return payload.message;
  }

  return GENERIC_ERROR_MESSAGE;
}

function isDuplicateEmailMessage(message: string) {
  const normalizedMessage = message.toLowerCase();

  return (
    normalizedMessage.includes("already registered") ||
    normalizedMessage.includes("already in use")
  );
}

function isInvalidPasswordMessage(message: string) {
  return message.toLowerCase().includes("invalid password");
}

function isNoOpEmailChangeMessage(message: string) {
  const normalizedMessage = message.toLowerCase();

  return (
    normalizedMessage.includes("email is the same") ||
    normalizedMessage.includes("already verified")
  );
}

export function SettingsShell({
  closureBlockedReason = null,
  initialProfile = defaultProfileValues,
  twoFactor = {
    enabled: false,
    hasPassword: true,
    required: false,
    ssoProviderName: null,
  },
}: SettingsShellProps) {
  const closureCopy = useClosureCopy();
  const [profileValues, setProfileValues] = useState(initialProfile);
  const [savedProfileValues, setSavedProfileValues] = useState(initialProfile);
  const [profileErrors, setProfileErrors] = useState<ProfileErrors>({});
  const [passwordValues, setPasswordValues] = useState(defaultPasswordValues);
  const [passwordErrors, setPasswordErrors] = useState<PasswordErrors>({});
  const [feedback, setFeedback] = useState<FeedbackMessage>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [isClosureDialogOpen, setIsClosureDialogOpen] = useState(false);
  const [closureConfirmation, setClosureConfirmation] = useState("");

  const isBusy = pendingAction !== null;
  const isClosureConfirmationValid =
    closureConfirmation.trim().toLowerCase() === CLOSURE_CONFIRMATION_PHRASE;

  function handleProfileChange(field: keyof ProfileValues) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;

      setProfileValues((currentValues) => ({
        ...currentValues,
        [field]: nextValue,
      }));
      setProfileErrors((currentErrors) => ({
        ...currentErrors,
        [field]: undefined,
      }));
      setFeedback(null);
    };
  }

  function handlePasswordChange(field: keyof PasswordValues) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;

      setPasswordValues((currentValues) => ({
        ...currentValues,
        [field]: nextValue,
      }));
      setPasswordErrors((currentErrors) => ({
        ...currentErrors,
        [field]: undefined,
      }));
      setFeedback(null);
    };
  }

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isBusy) {
      return;
    }

    const trimmedValues = trimProfileValues(profileValues);
    const nextErrors = validateProfileValues(trimmedValues);

    if (Object.keys(nextErrors).length > 0) {
      setProfileValues(trimmedValues);
      setProfileErrors(nextErrors);
      setFeedback(null);
      return;
    }

    setProfileValues(trimmedValues);
    setProfileErrors({});
    setFeedback(null);
    setPendingAction("profile");

    try {
      const nameChanged =
        trimmedValues.fullName !== savedProfileValues.fullName;
      const emailChanged =
        trimmedValues.email.trim().toLowerCase() !==
        savedProfileValues.email.trim().toLowerCase();
      let nextSavedProfile = savedProfileValues;

      if (nameChanged) {
        const response = await fetch("/api/account/profile", {
          body: JSON.stringify({
            email: savedProfileValues.email,
            fullName: trimmedValues.fullName,
          }),
          headers: {
            "content-type": "application/json",
          },
          method: "PATCH",
        });
        const payload = await readApiPayload(response);

        if (!response.ok) {
          const fieldErrors = payload?.fieldErrors ?? {};
          const errorMessage = extractApiErrorMessage(payload);

          setProfileErrors({
            email:
              typeof fieldErrors.email === "string"
                ? fieldErrors.email
                : isDuplicateEmailMessage(errorMessage)
                  ? "Questa email è già registrata"
                  : undefined,
            fullName:
              typeof fieldErrors.fullName === "string"
                ? fieldErrors.fullName
                : undefined,
          });
          setFeedback({
            message:
              typeof fieldErrors.email === "string" ||
              typeof fieldErrors.fullName === "string"
                ? "Correggi i campi evidenziati."
                : errorMessage,
            tone: "error",
          });
          return;
        }

        nextSavedProfile = {
          email: savedProfileValues.email,
          fullName: trimmedValues.fullName,
        };
        setSavedProfileValues(nextSavedProfile);
      }

      if (emailChanged) {
        const response = await fetch("/api/auth/change-email", {
          body: JSON.stringify({
            callbackURL: `${window.location.origin}/settings`,
            newEmail: trimmedValues.email,
          }),
          headers: {
            "content-type": "application/json",
          },
          method: "POST",
        });
        const payload = await readApiPayload(response);

        if (!response.ok) {
          const errorMessage = extractApiErrorMessage(payload);

          setProfileErrors({
            email: isDuplicateEmailMessage(errorMessage)
              ? "Questa email è già registrata"
              : isNoOpEmailChangeMessage(errorMessage)
                ? "Inserisci un indirizzo email diverso"
                : undefined,
            fullName: undefined,
          });
          setProfileValues({
            email: trimmedValues.email,
            fullName: nextSavedProfile.fullName,
          });
          setFeedback({
            message:
              isDuplicateEmailMessage(errorMessage) ||
              isNoOpEmailChangeMessage(errorMessage)
                ? "Correggi i campi evidenziati."
                : errorMessage,
            tone: "error",
          });
          return;
        }

        setProfileValues(nextSavedProfile);
        setProfileErrors({});
        setFeedback({
          message: nameChanged
            ? "Profilo aggiornato. Se la modifica dell'email può procedere, riceverai i passaggi successivi via email."
            : "Se la modifica dell'email può procedere, riceverai i passaggi successivi via email.",
          tone: "success",
        });
        return;
      }

      setProfileValues(nextSavedProfile);
      setProfileErrors({});
      setFeedback({
        message: "Profilo aggiornato.",
        tone: "success",
      });
    } catch {
      setFeedback({
        message: GENERIC_ERROR_MESSAGE,
        tone: "error",
      });
    } finally {
      setPendingAction(null);
    }
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isBusy) {
      return;
    }

    const nextErrors = validatePasswordValues(passwordValues);

    if (Object.keys(nextErrors).length > 0) {
      setPasswordErrors(nextErrors);
      setFeedback(null);
      return;
    }

    setPasswordErrors({});
    setFeedback(null);
    setPendingAction("password");

    try {
      const response = await fetch("/api/auth/change-password", {
        body: JSON.stringify({
          ...passwordValues,
          revokeOtherSessions: true,
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      });
      const payload = await readApiPayload(response);

      if (!response.ok) {
        const errorMessage = extractApiErrorMessage(payload);
        const newPasswordError =
          describePasswordRefusal({ message: errorMessage }) ?? undefined;
        const invalidCurrentPassword = isInvalidPasswordMessage(errorMessage);

        setPasswordErrors({
          currentPassword: invalidCurrentPassword
            ? "La password attuale non è corretta"
            : undefined,
          newPassword: newPasswordError,
        });
        setFeedback({
          message:
            invalidCurrentPassword || newPasswordError
              ? "Correggi i campi evidenziati."
              : errorMessage,
          tone: "error",
        });
        return;
      }

      setPasswordValues(defaultPasswordValues);
      setPasswordErrors({});
      setFeedback({
        message: "Password aggiornata.",
        tone: "success",
      });
    } catch {
      setFeedback({
        message: GENERIC_ERROR_MESSAGE,
        tone: "error",
      });
    } finally {
      setPendingAction(null);
    }
  }

  async function handleResetPasswordLink() {
    if (isBusy) {
      return;
    }

    const trimmedProfileValues = trimProfileValues(profileValues);
    const nextErrors = validateProfileValues(trimmedProfileValues);

    if (nextErrors.email) {
      setProfileValues(trimmedProfileValues);
      setProfileErrors((currentErrors) => ({
        ...currentErrors,
        email: nextErrors.email,
      }));
      setFeedback(null);
      return;
    }

    setProfileValues(trimmedProfileValues);
    setProfileErrors((currentErrors) => ({
      ...currentErrors,
      email: undefined,
    }));
    setFeedback(null);
    setPendingAction("reset");

    try {
      const response = await fetch("/api/auth/request-password-reset", {
        body: JSON.stringify({
          email: trimmedProfileValues.email,
          redirectTo: `${window.location.origin}/login`,
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      });
      const payload = await readApiPayload(response);

      if (!response.ok) {
        setFeedback({
          message: extractApiErrorMessage(payload),
          tone: "error",
        });
        return;
      }

      setFeedback({
        message: "Link per reimpostare la password inviato.",
        tone: "success",
      });
    } catch {
      setFeedback({
        message: GENERIC_ERROR_MESSAGE,
        tone: "error",
      });
    } finally {
      setPendingAction(null);
    }
  }

  function openClosureDialog() {
    if (isBusy) {
      return;
    }

    setClosureConfirmation("");
    setFeedback(null);
    setIsClosureDialogOpen(true);
  }

  function closeClosureDialog() {
    if (pendingAction === "closure") {
      return;
    }

    setClosureConfirmation("");
    setIsClosureDialogOpen(false);
  }

  async function handleClosureSubmit() {
    if (pendingAction === "closure" || !isClosureConfirmationValid) {
      return;
    }

    setFeedback(null);
    setPendingAction("closure");

    try {
      const response = await fetch("/api/account/closure-request", {
        body: JSON.stringify({
          confirmation: CLOSURE_CONFIRMATION_PHRASE,
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      });
      const payload = await readApiPayload(response);

      if (!response.ok) {
        setFeedback({
          message: extractApiErrorMessage(payload),
          tone: "error",
        });
        return;
      }

      setClosureConfirmation("");
      setIsClosureDialogOpen(false);
      setFeedback({
        message:
          "Abbiamo ricevuto la tua richiesta. Scarica entro 30 giorni i documenti che vuoi conservare.",
        tone: "success",
      });
    } catch {
      setFeedback({
        message: GENERIC_ERROR_MESSAGE,
        tone: "error",
      });
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        description="Gestisci il tuo profilo di mittente, la password, la verifica in due passaggi e il ciclo di vita dell'account."
        title="Impostazioni"
      />

      {feedback ? <SettingsFeedback feedback={feedback} /> : null}

      <section data-animate="enter" data-animate-delay="1">
        <div className="space-y-5">
          <div className="panel space-y-5 p-6 sm:p-8">
            <SectionHeading title="Profilo" />

            <form className="space-y-5" onSubmit={handleProfileSubmit}>
              <div className="grid gap-4 sm:grid-cols-2">
                <FieldShell
                  disabled={isBusy}
                  error={profileErrors.fullName}
                  label="Nome completo"
                  name="fullName"
                  onChange={handleProfileChange("fullName")}
                  readOnly={false}
                  value={profileValues.fullName}
                />
                <FieldShell
                  disabled={isBusy}
                  error={profileErrors.email}
                  label="Email"
                  name="email"
                  onChange={handleProfileChange("email")}
                  readOnly={false}
                  type="email"
                  value={profileValues.email}
                />
              </div>
              <p className="text-sm leading-6 text-(--secondary)">
                Le modifiche all&apos;email vengono verificate prima tramite la
                casella attuale, poi tramite quella nuova.
              </p>

              <ShellButton
                className="w-fit"
                loading={pendingAction === "profile"}
                type="submit"
              >
                {pendingAction === "profile"
                  ? "Salvataggio..."
                  : "Salva modifiche"}
              </ShellButton>
            </form>
          </div>

          <div className="panel p-6 sm:p-8">
            <div className="space-y-5">
              <SectionHeading title="Password" />

              <form className="space-y-5" onSubmit={handlePasswordSubmit}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FieldShell
                    disabled={isBusy}
                    error={passwordErrors.currentPassword}
                    label="Password attuale"
                    name="currentPassword"
                    onChange={handlePasswordChange("currentPassword")}
                    placeholder="••••••••••"
                    readOnly={false}
                    type="password"
                    value={passwordValues.currentPassword}
                  />
                  <FieldShell
                    disabled={isBusy}
                    error={passwordErrors.newPassword}
                    helper="Deve contenere almeno 15 caratteri"
                    label="Nuova password"
                    name="newPassword"
                    onChange={handlePasswordChange("newPassword")}
                    placeholder="•••••••••••••••"
                    readOnly={false}
                    type="password"
                    value={passwordValues.newPassword}
                  />
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                  <ShellButton
                    className="w-fit"
                    loading={pendingAction === "password"}
                    type="submit"
                  >
                    {pendingAction === "password"
                      ? "Aggiornamento..."
                      : "Aggiorna password"}
                  </ShellButton>
                  <ShellButton
                    disabled={isBusy}
                    loading={pendingAction === "reset"}
                    onClick={handleResetPasswordLink}
                    variant="secondary"
                  >
                    {pendingAction === "reset"
                      ? "Invio..."
                      : "Inviami un link di reimpostazione"}
                  </ShellButton>
                </div>
              </form>
            </div>
          </div>

          <TwoFactorPanel
            enabled={twoFactor.enabled}
            hasPassword={twoFactor.hasPassword ?? true}
            required={twoFactor.required}
            ssoProviderName={twoFactor.ssoProviderName ?? null}
          />

          <SessionsPanel />

          <div className="panel p-6 sm:p-8">
            <div className="space-y-5">
              <SectionHeading title="Zona pericolosa" />
              <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
                {closureCopy}
              </p>
              {closureBlockedReason ? (
                <p className="notice notice-warning max-w-2xl" role="status">
                  {closureBlockedReason}
                </p>
              ) : (
                <ShellButton
                  className="w-fit border-[rgba(180,35,24,0.35)] text-(--danger) hover:border-(--danger) hover:bg-(--danger-soft) hover:text-(--danger)"
                  disabled={isBusy}
                  onClick={openClosureDialog}
                  variant="secondary"
                >
                  Richiedi la chiusura dell&apos;account
                </ShellButton>
              )}
            </div>
          </div>
        </div>
      </section>

      {isClosureDialogOpen ? (
        <AccountClosureDialog
          confirmationValue={closureConfirmation}
          isReady={isClosureConfirmationValid}
          isSubmitting={pendingAction === "closure"}
          onCancel={closeClosureDialog}
          onChange={setClosureConfirmation}
          onConfirm={handleClosureSubmit}
        />
      ) : null}
    </div>
  );
}

function SectionHeading({ title }: Readonly<{ title: string }>) {
  return (
    <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
      {title}
    </h2>
  );
}

function SettingsFeedback({
  feedback,
}: Readonly<{
  feedback: Exclude<FeedbackMessage, null>;
}>) {
  return (
    <section
      className={`notice ${
        feedback.tone === "success" ? "notice-success" : "notice-danger"
      }`}
      role={feedback.tone === "error" ? "alert" : "status"}
    >
      <p>{feedback.message}</p>
    </section>
  );
}

type AccountClosureDialogProps = {
  confirmationValue: string;
  isReady: boolean;
  isSubmitting: boolean;
  onCancel: () => void;
  onChange: (value: string) => void;
  onConfirm: () => void;
};

function useClosureCopy(): string {
  const { hosted, productName } = useBranding();

  return hosted
    ? `Prima di chiudere l'account, scarica i documenti che vuoi conservare. Dopo la chiusura, ${productName} mantiene una finestra di esportazione di 30 giorni, poi elimina i documenti archiviati, i modelli e i dati delle buste. I firmatari conservano le copie ricevute via email.`
    : `Prima di chiudere l'account, scarica i documenti che vuoi conservare. Dopo 30 giorni le bozze, le buste non completate e i modelli vengono eliminati. I documenti completati e i relativi registri di controllo restano in ${productName}: passano a un amministratore, perché sono documenti dell'organizzazione.`;
}

function AccountClosureDialog({
  confirmationValue,
  isReady,
  isSubmitting,
  onCancel,
  onChange,
  onConfirm,
}: AccountClosureDialogProps) {
  const closureCopy = useClosureCopy();

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isSubmitting) {
          onCancel();
        }
      }}
    >
      <DialogContent className="max-w-lg sm:p-8" showCloseButton={false}>
        <div className="space-y-5">
          <DialogHeader className="space-y-3">
            <DialogTitle>Richiedere la chiusura dell&apos;account?</DialogTitle>
            <DialogDescription className="text-sm leading-6 text-(--secondary)">
              {closureCopy}
            </DialogDescription>
          </DialogHeader>

          <Field className="gap-2 text-sm">
            <FieldLabel
              className="text-[0.8125rem] font-semibold text-(--secondary)"
              htmlFor="close-account-confirmation"
            >
              Digita &quot;chiudi il mio account&quot; per confermare:
            </FieldLabel>
            <Input
              aria-label='Digita "chiudi il mio account" per confermare:'
              disabled={isSubmitting}
              id="close-account-confirmation"
              onChange={(event) => onChange(event.target.value)}
              type="text"
              value={confirmationValue}
            />
          </Field>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <ShellButton
              disabled={isSubmitting}
              onClick={onCancel}
              variant="secondary"
            >
              Annulla
            </ShellButton>
            <ShellButton
              disabled={!isReady}
              loading={isSubmitting}
              onClick={onConfirm}
              variant="danger"
            >
              {isSubmitting ? "Invio richiesta..." : "Richiedi chiusura"}
            </ShellButton>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
