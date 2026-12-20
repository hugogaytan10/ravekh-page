import React, { useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import cuponsito from "../assets/cuponsito.png";
import { useCouponsTheme } from "../interface/useCouponsTheme";
import { redeemCouponByUser } from "../services/couponsApi";
import { getCuponesUserName } from "../services/session";
import { readPosSessionSnapshot, resolvePosOperatorRole } from "../../../../pos/shared/config/posSession";
import { POS_V2_PATHS } from "../../../../pos/routing/PosV2Paths";

const CouponWebRedeemPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { theme } = useCouponsTheme();
  const userName = getCuponesUserName();

  const couponId = useMemo(() => Number(searchParams.get("couponId")), [searchParams]);
  const userId = useMemo(() => Number(searchParams.get("userId")), [searchParams]);

  const isValidPayload = Number.isSafeInteger(couponId) && couponId > 0 && Number.isSafeInteger(userId) && userId > 0;
  const posSession = readPosSessionSnapshot();
  const posRole = resolvePosOperatorRole(posSession.token);
  const hasPosSession = posSession.token.length > 0 && Number.isFinite(posSession.businessId) && posSession.businessId > 0;
  const canRedeemFromWeb = posRole === "admin" || posRole === "manager" || posRole === "staff";

  const redeeming = useRef(false);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [message, setMessage] = useState("");

  const canSubmit = hasPosSession && canRedeemFromWeb && isValidPayload;
  const signIn = () => navigate(POS_V2_PATHS.login, {
    state: { couponReturnTo: window.location.pathname + window.location.search },
  });

  const redeem = async () => {
    if (!canSubmit || redeeming.current || status === "success") return;
    redeeming.current = true;
    setStatus("loading");
    setMessage("Canjeando el cupón…");
    try {
      await redeemCouponByUser(couponId, userId);
      setStatus("success");
      setMessage(`Cupón #${couponId} canjeado correctamente.`);
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "No se pudo canjear el cupón.");
    } finally {
      redeeming.current = false;
    }
  };

  return (
    <div
      className="min-h-screen relative overflow-hidden flex justify-center px-4 pb-36 transition-colors"
      style={{ backgroundColor: theme.background }}
    >
      <div
        className="absolute top-[-160px] right-[-200px] w-[380px] h-[380px] rounded-full opacity-80"
        style={{ backgroundColor: theme.accent }}
      />
      <div
        className="absolute bottom-[-200px] left-[-220px] w-[420px] h-[420px] rounded-full opacity-80"
        style={{ backgroundColor: theme.accent }}
      />

      <div className="relative w-full max-w-[460px] z-10">
        <header className="flex items-center gap-3 pt-8 px-1" style={{ color: theme.textPrimary }}>
          <button
            type="button"
            onClick={() => navigate("/more")}
            className="h-12 w-12 rounded-2xl border flex items-center justify-center shadow-[0_12px_24px_rgba(0,0,0,0.12)]"
            style={{ backgroundColor: theme.surface, borderColor: theme.border }}
          >
            <span className="text-lg">←</span>
          </button>
          <div className="flex items-center gap-3">
            <div
              className="h-12 w-12 rounded-full border-2 flex items-center justify-center"
              style={{ backgroundColor: theme.accent, borderColor: theme.accentSoft }}
            >
              <img src={cuponsito} alt="Avatar" className="h-8 w-8 object-contain" />
            </div>
            <div>
              <p className="text-sm font-semibold">Hola{userName ? ` ${userName}` : ""}</p>
              <p className="text-sm" style={{ color: theme.textMuted }}>
                Canje de cupón en web
              </p>
            </div>
          </div>
        </header>

        <main className="mt-8 relative space-y-5">
          <section
            className="rounded-2xl px-5 py-5 shadow-[0_14px_28px_rgba(0,0,0,0.22)] border"
            style={{ backgroundColor: theme.surface, color: theme.textPrimary, borderColor: theme.border }}
          >
            <p className="text-base font-extrabold">Canje de cupón</p>
            <p
              role="status"
              className={`mt-3 text-sm font-semibold ${
                status === "success" ? "text-emerald-500" : status === "error" ? "text-red-500" : ""
              }`}
              style={status === "loading" ? { color: theme.textMuted } : undefined}
            >
              {message || (!isValidPayload
                ? "El QR no contiene un cupón válido."
                : !hasPosSession
                  ? "Inicia sesión en el POS para canjear este cupón."
                  : !canRedeemFromWeb
                    ? "Tu cuenta no tiene permiso para canjear cupones."
                    : `Confirma el canje del cupón #${couponId}.`)}
            </p>
            {isValidPayload && !hasPosSession && (
              <button type="button" className="mt-4 underline font-semibold" onClick={signIn}>Iniciar sesión en POS</button>
            )}
            {canSubmit && status !== "success" && (
              <button type="button" className="mt-4 underline font-semibold" disabled={status === "loading"} onClick={() => void redeem()}>Canjear cupón</button>
            )}
            {status === "success" && (
              <button type="button" className="mt-4 underline font-semibold" onClick={() => navigate(POS_V2_PATHS.loyalty)}>Volver a Fidelidad</button>
            )}
          </section>
        </main>
      </div>
    </div>
  );
};

export { CouponWebRedeemPage };
export default CouponWebRedeemPage;
