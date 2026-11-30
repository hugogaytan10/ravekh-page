import {useEffect, useState} from "react";
import {FetchHttpClient} from "../../../../core/api/FetchHttpClient";
import {getPosApiBaseUrl} from "../config/posEnv";

export function usePosCrmVisibility(businessId: number, token: string) {
  const [availability, setAvailability] = useState<{businessId: number; token: string; visible: boolean} | null>(null);
  useEffect(() => {
    setAvailability(null);
    if (!token || !businessId) return;
    let active = true;
    void new FetchHttpClient(getPosApiBaseUrl()).request<{businessId: number; crmEnabled: boolean}>({
      method: "GET", path: "feature-flags", token, skipBranchHeader: true,
    }).then(flags => {
      if (active) setAvailability({businessId, token, visible: flags.crmEnabled === true && Number(flags.businessId) === businessId});
    }).catch(() => { if (active) setAvailability({businessId, token, visible: false}); });
    return () => { active = false; };
  }, [businessId, token]);
  if (!token || !businessId) return false;
  return availability?.businessId === businessId && availability.token === token ? availability.visible : null;
}
