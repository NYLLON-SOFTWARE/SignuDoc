"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type FormEvent } from "react";

import { useBranding } from "@/components/layout/branding-provider";
import {
  describeSsoError,
  SsoButton,
  type SsoOption,
} from "@/components/auth/sso-button";
import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import { authClient } from "@/lib/auth/client";
import {
  describePasswordRefusal,
  newPasswordLengthError,
  PASSWORD_TOO_LONG_MESSAGE,
  PASSWORD_TOO_SHORT_MESSAGE,
} from "@/lib/password-messages";
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
} from "@/lib/schemas/auth";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const verificationRequiredMessage =
  "Verifica la tua email prima di accedere. Controlla la tua casella di posta: ti abbiamo inviato un nuovo link.";

type AuthErrorLike = {
  code?: string;
  message?: string;
};

type LoginFormValues = {
  email: string;
  password: string;
};

type ForgotPasswordFormValues = {
  email: string;
};

type LoginFormErrors = Partial<Record<keyof LoginFormValues, string>>;
type ForgotPasswordFormErrors = Partial<
  Record<keyof ForgotPasswordFormValues, string>
>;

type LoginShellProps = {
  /** "on", "off", or "fallback": off, but a few addresses may still use one. */
  passwordSignIn?: "fallback" | "off" | "on";
  resetError?: string | null;
  resetToken?: string | null;
  sso?: SsoOption | null;
  /** The ?error= single sign-on came back with. */
  ssoError?: string | null;
};

type ForgotPasswordModel = {
  bannerMessage: string | null;
  errors: ForgotPasswordFormErrors;
  isOpen: boolean;
  isSubmitting: boolean;
  successMessage: string | null;
  values: ForgotPasswordFormValues;
};

function createLoginFormValues(): LoginFormValues {
  return {
    email: "",
    password: "",
  };
}

function createForgotPasswordValues(
  email: string,
  trim = false,
): ForgotPasswordFormValues {
  return {
    email: trim ? email.trim() : email,
  };
}

function createForgotPasswordModel(
  email: string,
  overrides: Partial<Omit<ForgotPasswordModel, "values">> = {},
): ForgotPasswordModel {
  return {
    bannerMessage: null,
    errors: {},
    isOpen: false,
    isSubmitting: false,
    successMessage: null,
    values: createForgotPasswordValues(email),
    ...overrides,
  };
}

function trimLoginValues(values: LoginFormValues): LoginFormValues {
  return {
    email: values.email.trim(),
    password: values.password,
  };
}

function trimForgotPasswordValues(
  values: ForgotPasswordFormValues,
): ForgotPasswordFormValues {
  return createForgotPasswordValues(values.email, true);
}

function normalizeAuthErrorMessage(
  error: AuthErrorLike | null | undefined,
): string {
  return error?.message?.trim().toLowerCase() ?? "";
}

export function LoginShell(props: LoginShellProps) {
  return <LiveLoginShell {...props} />;
}

function LiveLoginShell({
  passwordSignIn = "on",
  resetError = null,
  resetToken = null,
  sso = null,
  ssoError = null,
}: LoginShellProps) {
  const router = useRouter();
  const { signupAvailable } = useBranding();
  const [values, setValues] = useState<LoginFormValues>(
    createLoginFormValues(),
  );
  const [errors, setErrors] = useState<LoginFormErrors>({});
  const [bannerMessage, setBannerMessage] = useState<string | null>(
    resetError === "INVALID_TOKEN"
      ? "Questo link di reimpostazione non è valido o è scaduto."
      : ssoError
        ? describeSsoError(ssoError, { passwordSignIn })
        : null,
  );
  // With password sign-in off, the form is only shown on request, for the
  // few addresses that keep a password for when single sign-on is down.
  const [showPasswordForm, setShowPasswordForm] = useState(
    passwordSignIn === "on",
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [forgotPassword, setForgotPassword] = useState<ForgotPasswordModel>(
    createForgotPasswordModel(""),
  );
  const [isResendingVerification, setIsResendingVerification] = useState(false);
  const [showResendVerification, setShowResendVerification] = useState(false);
  // The password was right and the account uses two-step sign-in.
  const [needsSecondStep, setNeedsSecondStep] = useState(false);

  function handleChange(field: keyof LoginFormValues) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;

      setValues((currentValues) => ({
        ...currentValues,
        [field]: nextValue,
      }));
      setErrors((currentErrors) => ({
        ...currentErrors,
        [field]: undefined,
      }));
      setBannerMessage(null);
      setShowResendVerification(false);
    };
  }

  function openForgotPasswordModal() {
    setForgotPassword(
      createForgotPasswordModel(values.email.trim(), { isOpen: true }),
    );
  }

  function closeForgotPasswordModal() {
    if (forgotPassword.isSubmitting) {
      return;
    }

    setForgotPassword(createForgotPasswordModel(values.email.trim()));
  }

  function handleForgotPasswordChange(event: ChangeEvent<HTMLInputElement>) {
    const nextValue = event.target.value;

    setForgotPassword((currentForgotPassword) => ({
      ...currentForgotPassword,
      bannerMessage: null,
      errors: {
        ...currentForgotPassword.errors,
        email: undefined,
      },
      successMessage: null,
      values: createForgotPasswordValues(nextValue),
    }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const trimmedValues = trimLoginValues({
      email: String(formData.get("login-email") ?? values.email),
      password: String(formData.get("login-password") ?? values.password),
    });
    const validationResult = loginSchema.safeParse(trimmedValues);

    if (!validationResult.success) {
      const nextErrors: LoginFormErrors = {};

      for (const issue of validationResult.error.issues) {
        const field = issue.path[0];

        if (field === "email") {
          nextErrors.email = "Inserisci un indirizzo email valido";
        }

        if (field === "password") {
          nextErrors.password = "Inserisci la tua password";
        }
      }

      setValues(trimmedValues);
      setErrors(nextErrors);
      setBannerMessage(null);
      return;
    }

    setValues(validationResult.data);
    setErrors({});
    setBannerMessage(null);
    setShowResendVerification(false);
    setIsSubmitting(true);

    const result = await authClient.signIn.email({
      email: validationResult.data.email,
      password: validationResult.data.password,
    });

    if (result.error) {
      const normalizedErrorMessage = normalizeAuthErrorMessage(result.error);

      const errorCode = (result.error as AuthErrorLike).code;

      if (
        errorCode === "SIGN_IN_LOCKED" ||
        errorCode === "PASSWORD_SIGN_IN_OFF"
      ) {
        setBannerMessage(
          result.error.message ??
            "Troppe password errate. Riprova tra 15 minuti.",
        );
      } else if (normalizedErrorMessage.includes("email not verified")) {
        setBannerMessage(verificationRequiredMessage);
        setShowResendVerification(true);
      } else if (
        describePasswordRefusal(result.error) === PASSWORD_TOO_LONG_MESSAGE
      ) {
        // No account has a password this long, so it cannot be right. Say
        // why instead of "Something went wrong" (issue #57).
        setErrors({ password: PASSWORD_TOO_LONG_MESSAGE });
      } else {
        setBannerMessage(
          normalizedErrorMessage.includes("invalid email or password")
            ? "Email o password non validi. Riprova."
            : "Si è verificato un errore. Riprova.",
        );
      }
      setIsSubmitting(false);
      return;
    }

    if (
      result.data &&
      typeof result.data === "object" &&
      "twoFactorRedirect" in result.data
    ) {
      setNeedsSecondStep(true);
      setIsSubmitting(false);
      return;
    }

    router.replace("/dashboard");
  }

  async function handleForgotPasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (forgotPassword.isSubmitting) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const trimmedValues = trimForgotPasswordValues({
      email: String(
        formData.get("forgot-password-email") ?? forgotPassword.values.email,
      ),
    });
    const validationResult = forgotPasswordSchema.safeParse(trimmedValues);

    if (!validationResult.success) {
      setForgotPassword((currentForgotPassword) => ({
        ...currentForgotPassword,
        bannerMessage: null,
        errors: {
          email: "Inserisci un indirizzo email valido",
        },
        successMessage: null,
        values: trimmedValues,
      }));
      return;
    }

    setForgotPassword((currentForgotPassword) => ({
      ...currentForgotPassword,
      bannerMessage: null,
      errors: {},
      isSubmitting: true,
      successMessage: null,
      values: validationResult.data,
    }));

    const result = await authClient.requestPasswordReset({
      email: validationResult.data.email,
      redirectTo: `${window.location.origin}/login`,
    });

    setForgotPassword((currentForgotPassword) => ({
      ...currentForgotPassword,
      bannerMessage: result.error
        ? "Non è stato possibile inviare il link di reimpostazione. Riprova."
        : null,
      errors: {},
      isSubmitting: false,
      successMessage: result.error
        ? null
        : "Controlla la tua email: ti abbiamo inviato un link di reimpostazione.",
    }));
  }

  async function handleResendVerification() {
    const email = values.email.trim();

    if (!email || isResendingVerification) {
      return;
    }

    setIsResendingVerification(true);

    try {
      const response = await fetch("/api/auth/send-verification-email", {
        body: JSON.stringify({
          callbackURL: `${window.location.origin}/dashboard`,
          email,
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      });

      if (!response.ok) {
        setBannerMessage(
          "Non è stato possibile inviare di nuovo l'email di verifica.",
        );
        return;
      }

      setBannerMessage(
        "Email di verifica inviata. Controlla la tua casella di posta.",
      );
    } catch {
      setBannerMessage(
        "Non è stato possibile inviare di nuovo l'email di verifica.",
      );
    } finally {
      setIsResendingVerification(false);
    }
  }

  if (resetToken) {
    return <ResetPasswordCard resetToken={resetToken} />;
  }

  if (needsSecondStep) {
    return (
      <SecondStepCard
        onRestart={(message) => {
          setNeedsSecondStep(false);
          setValues((currentValues) => ({ ...currentValues, password: "" }));
          setBannerMessage(message);
        }}
        onSignedIn={() => router.replace("/dashboard")}
      />
    );
  }

  const formLocked = isSubmitting;
  const forgotPasswordLocked = forgotPassword.isSubmitting;

  return (
    <>
      <section className="panel w-full max-w-[460px] p-8 sm:p-10">
        <div className="space-y-7">
          <div className="space-y-2">
            <p className="section-eyebrow">Accedi</p>
            <h1 className="text-[clamp(1.875rem,4.5vw,2.375rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-(--fg)">
              Bentornato
            </h1>
          </div>

          {bannerMessage ? (
            <p className="notice notice-danger" role="alert">
              {bannerMessage}
            </p>
          ) : null}

          {sso ? (
            <SsoButton
              onError={setBannerMessage}
              sso={sso}
              variant={showPasswordForm ? "secondary" : "primary"}
            />
          ) : null}

          {sso && showPasswordForm ? (
            <p className="text-center text-xs font-semibold uppercase tracking-[0.12em] text-(--secondary)">
              oppure
            </p>
          ) : null}

          {showPasswordForm ? (
            <>
              <form className="space-y-5" noValidate onSubmit={handleSubmit}>
                <FieldShell
                  autoComplete="email"
                  disabled={formLocked}
                  error={errors.email}
                  label="Email"
                  name="login-email"
                  onChange={handleChange("email")}
                  placeholder="jane@acmecorp.com"
                  readOnly={formLocked}
                  type="email"
                  value={values.email}
                />
                <FieldShell
                  autoComplete="current-password"
                  disabled={formLocked}
                  error={errors.password}
                  label="Password"
                  name="login-password"
                  onChange={handleChange("password")}
                  readOnly={formLocked}
                  type="password"
                  value={values.password}
                />
                <ShellButton
                  className="w-full"
                  disabled={formLocked}
                  loading={isSubmitting}
                  type="submit"
                >
                  {isSubmitting ? "Accesso in corso..." : "Accedi"}
                </ShellButton>
                {showResendVerification ? (
                  <ShellButton
                    className="w-full"
                    disabled={formLocked}
                    loading={isResendingVerification}
                    onClick={handleResendVerification}
                    type="button"
                    variant="secondary"
                  >
                    {isResendingVerification
                      ? "Invio in corso..."
                      : "Invia di nuovo l'email di verifica"}
                  </ShellButton>
                ) : null}
              </form>
            </>
          ) : passwordSignIn === "fallback" ? (
            <button
              className="w-fit p-0 text-left text-sm font-bold text-(--accent-ink) underline-offset-4 hover:underline"
              onClick={() => setShowPasswordForm(true)}
              type="button"
            >
              Accedi invece con una password
            </button>
          ) : null}

          <div className="flex flex-col gap-3 border-t border-(--border) pt-5 text-sm text-(--secondary)">
            {showPasswordForm ? (
              <button
                className="w-fit p-0 text-left font-bold text-(--accent-ink) underline-offset-4 hover:underline"
                onClick={openForgotPasswordModal}
                type="button"
              >
                Hai dimenticato la password?
              </button>
            ) : null}
            {signupAvailable ? (
              <p>
                Non hai un account?{" "}
                <Link
                  className="font-bold text-(--accent-ink) underline-offset-4 hover:underline"
                  href="/signup"
                >
                  Registrati
                </Link>
              </p>
            ) : null}
          </div>
        </div>
      </section>

      <ForgotPasswordDialog
        bannerMessage={forgotPassword.bannerMessage}
        email={forgotPassword.values.email}
        emailError={forgotPassword.errors.email}
        isOpen={forgotPassword.isOpen}
        isSubmitting={forgotPasswordLocked}
        onClose={closeForgotPasswordModal}
        onEmailChange={handleForgotPasswordChange}
        onSubmit={handleForgotPasswordSubmit}
        successMessage={forgotPassword.successMessage}
      />
    </>
  );
}

type ForgotPasswordDialogProps = {
  bannerMessage: string | null;
  email: string;
  emailError?: string;
  isOpen: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onEmailChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  successMessage: string | null;
};

function ForgotPasswordDialog({
  bannerMessage,
  email,
  emailError,
  isOpen,
  isSubmitting,
  onClose,
  onEmailChange,
  onSubmit,
  successMessage,
}: ForgotPasswordDialogProps) {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-[560px] sm:p-8" showCloseButton={false}>
        <div className="space-y-6">
          <DialogHeader className="space-y-3">
            <DialogTitle>Reimposta la password</DialogTitle>
            <DialogDescription className="max-w-[40ch]">
              Inserisci l&apos;indirizzo email associato al tuo account e ti
              invieremo un link di reimpostazione.
            </DialogDescription>
          </DialogHeader>

          {bannerMessage ? (
            <p className="notice notice-danger" role="alert">
              {bannerMessage}
            </p>
          ) : null}

          {successMessage ? (
            <p className="notice notice-success" role="status">
              {successMessage}
            </p>
          ) : null}

          <form className="space-y-6" noValidate onSubmit={onSubmit}>
            <FieldShell
              autoComplete="email"
              disabled={isSubmitting}
              error={emailError}
              label="Email"
              name="forgot-password-email"
              onChange={onEmailChange}
              placeholder="jane@acmecorp.com"
              readOnly={isSubmitting}
              type="email"
              value={email}
            />

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <ShellButton
                disabled={isSubmitting}
                onClick={onClose}
                type="button"
                variant="secondary"
              >
                Annulla
              </ShellButton>
              <ShellButton
                disabled={isSubmitting}
                loading={isSubmitting}
                type="submit"
              >
                {isSubmitting
                  ? "Invio in corso..."
                  : "Invia link di reimpostazione"}
              </ShellButton>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordCard({ resetToken }: { resetToken: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const submittedPassword = String(
      formData.get("reset-password") ?? password,
    );
    const validationResult = resetPasswordSchema.safeParse({
      newPassword: submittedPassword,
    });

    if (!validationResult.success) {
      setError(
        newPasswordLengthError(submittedPassword) ?? PASSWORD_TOO_SHORT_MESSAGE,
      );
      setSuccessMessage(null);
      return;
    }

    setPassword(validationResult.data.newPassword);
    setError(null);
    setSuccessMessage(null);
    setIsSubmitting(true);

    const result = await authClient.resetPassword({
      newPassword: validationResult.data.newPassword,
      token: resetToken,
    });

    if (result.error) {
      const normalizedErrorMessage = normalizeAuthErrorMessage(result.error);

      setError(
        normalizedErrorMessage.includes("invalid token")
          ? "Questo link di reimpostazione non è valido o è scaduto."
          : (describePasswordRefusal(result.error) ??
              "Si è verificato un errore. Riprova."),
      );
      setIsSubmitting(false);
      return;
    }

    setSuccessMessage(
      "La tua password è stata reimpostata. Accedi con la nuova password.",
    );
    setIsSubmitting(false);
  }

  const formLocked = isSubmitting;

  return (
    <section className="panel w-full max-w-[440px] p-8 sm:p-10">
      <div className="space-y-8">
        <div className="space-y-2">
          <p className="section-eyebrow">Reimposta password</p>
          <h1 className="text-[clamp(1.875rem,4.5vw,2.375rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-(--fg)">
            Crea una nuova password
          </h1>
        </div>

        {error ? (
          <p className="notice notice-danger" role="alert">
            {error}
          </p>
        ) : null}

        {successMessage ? (
          <p className="notice notice-success" role="status">
            {successMessage}
          </p>
        ) : null}

        <form className="space-y-5" noValidate onSubmit={handleSubmit}>
          <FieldShell
            autoComplete="new-password"
            disabled={formLocked}
            error={error ?? undefined}
            helper="Almeno 15 caratteri"
            label="Nuova password"
            name="reset-password"
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
              setSuccessMessage(null);
            }}
            readOnly={formLocked}
            type="password"
            value={password}
          />
          <ShellButton
            className="w-full"
            disabled={formLocked}
            loading={isSubmitting}
            type="submit"
          >
            {isSubmitting ? "Aggiornamento password..." : "Aggiorna password"}
          </ShellButton>
        </form>
      </div>
    </section>
  );
}

type SecondStepCardProps = {
  /** Back to the password, with a reason to show there. */
  onRestart: (message: string) => void;
  onSignedIn: () => void;
};

function SecondStepCard({ onRestart, onSignedIn }: SecondStepCardProps) {
  const [code, setCode] = useState("");
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const trimmed = code.replace(/\s+/g, "");

    if (!useBackupCode && !/^\d{6}$/.test(trimmed)) {
      setError(
        "Inserisci il codice a 6 cifre mostrato dalla tua app di autenticazione.",
      );
      return;
    }

    if (useBackupCode && trimmed.length === 0) {
      setError("Inserisci uno dei tuoi codici di backup.");
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const response = await fetch(
        useBackupCode
          ? "/api/auth/two-factor/verify-backup-code"
          : "/api/auth/two-factor/verify-totp",
        {
          body: JSON.stringify({ code: trimmed }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );

      if (response.ok) {
        onSignedIn();
        return;
      }

      const payload = (await response.json().catch(() => null)) as {
        code?: string;
        message?: string;
      } | null;

      switch (payload?.code) {
        case "INVALID_CODE":
          setError(
            "Il codice non è corretto. Controlla l'ora del telefono e prova con il codice più recente.",
          );
          break;
        case "INVALID_BACKUP_CODE":
          setError("Il codice di backup non è corretto o è già stato usato.");
          break;
        case "ACCOUNT_TEMPORARILY_LOCKED":
          setError(
            "Troppi codici errati. L'accesso con verifica in due passaggi è bloccato per 15 minuti.",
          );
          break;
        case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
          onRestart(
            "Troppi codici errati. Accedi di nuovo per avere un altro tentativo.",
          );
          return;
        case "INVALID_TWO_FACTOR_COOKIE":
          onRestart("Hai impiegato troppo tempo. Accedi di nuovo.");
          return;
        default:
          setError("Si è verificato un errore. Riprova.");
      }
    } catch {
      setError("Si è verificato un errore. Riprova.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="panel w-full max-w-[460px] p-8 sm:p-10">
      <div className="space-y-7">
        <div className="space-y-2">
          <p className="section-eyebrow">Verifica in due passaggi</p>
          <h1 className="text-[clamp(1.875rem,4.5vw,2.375rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-(--fg)">
            {useBackupCode
              ? "Inserisci un codice di backup"
              : "Inserisci il codice"}
          </h1>
          <p className="text-sm leading-6 text-(--secondary)">
            {useBackupCode
              ? "Ogni codice di backup può essere usato una sola volta."
              : "Apri la tua app di autenticazione e inserisci il codice a 6 cifre che mostra."}
          </p>
        </div>

        {error ? (
          <p className="notice notice-danger" role="alert">
            {error}
          </p>
        ) : null}

        <form className="space-y-5" noValidate onSubmit={handleSubmit}>
          <FieldShell
            autoComplete="one-time-code"
            disabled={isSubmitting}
            label={useBackupCode ? "Codice di backup" : "Codice a 6 cifre"}
            name="second-step-code"
            onChange={(event) => {
              setCode(event.target.value);
              setError(null);
            }}
            readOnly={isSubmitting}
            value={code}
          />
          <ShellButton
            className="w-full"
            disabled={isSubmitting}
            loading={isSubmitting}
            type="submit"
          >
            {isSubmitting ? "Verifica in corso..." : "Continua"}
          </ShellButton>
        </form>

        <div className="border-t border-(--border) pt-5 text-sm">
          <button
            className="w-fit p-0 text-left font-bold text-(--accent-ink) underline-offset-4 hover:underline"
            onClick={() => {
              setUseBackupCode((current) => !current);
              setCode("");
              setError(null);
            }}
            type="button"
          >
            {useBackupCode
              ? "Usa invece un codice dalla tua app"
              : "Hai perso il telefono? Usa un codice di backup"}
          </button>
        </div>
      </div>
    </section>
  );
}
