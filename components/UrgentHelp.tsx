import { URGENT_HELP } from "@/lib/care";
import type { LanguageCode } from "@/lib/languages";

/** Fixed advice, never written by a model, with the numbers one tap away. */
export function UrgentHelp({ language, onDismiss }: { language: LanguageCode; onDismiss?: () => void }) {
  return (
    <div className="urgent" role="alert">
      <p lang={language}>{URGENT_HELP[language]}</p>
      <div className="actions">
        <a className="primary call-button" href="tel:112">
          Call 112
        </a>
        <a className="plain" href="tel:108">
          Call 108
        </a>
        {onDismiss && (
          <button type="button" className="plain" onClick={onDismiss}>
            This is sorted
          </button>
        )}
      </div>
    </div>
  );
}
