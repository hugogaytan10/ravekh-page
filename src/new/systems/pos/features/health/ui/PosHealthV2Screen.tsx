import {SkeletonRows, SkeletonText} from '../../../../../core/ui/LayoutSkeleton';

import { useEffect, useMemo, useState } from "react";
import { ModernSystemsFactory } from "../../../../../index";
import { getPosApiBaseUrl } from "../../../shared/config/posEnv";
import { HealthVm } from "../pages/HealthPage";
import { PosV2Shell } from "../../../shared/ui/PosV2Shell";

const API_BASE_URL = getPosApiBaseUrl();

export const PosHealthV2Screen = () => {
  const [health, setHealth] = useState<HealthVm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const page = useMemo(() => {
    const factory = new ModernSystemsFactory(API_BASE_URL);
    return factory.createPosHealthPage();
  }, []);

  useEffect(() => {
    let mounted = true;

    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const currentHealth = await page.loadHealth();
        if (mounted) {
          setHealth(currentHealth);
        }
      } catch (cause) {
        if (mounted) {
          setError(cause instanceof Error ? cause.message : "Unable to validate API health.");
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    run();

    return () => {
      mounted = false;
    };
  }, [page]);

  return (
    <PosV2Shell title="Health" subtitle="Monitoreo técnico del POS v2">
      {loading ? <SkeletonRows count={1} label="Cargando health…"><ul><li><SkeletonText /></li><li><SkeletonText /></li><li><SkeletonText /></li></ul></SkeletonRows> : null}
      {error ? <p role="alert">{error}</p> : null}
      {health ? (
        <ul>
          <li>status: {health.status}</li>
          <li>healthy: {String(health.healthy)}</li>
          <li>checkedAt: {health.checkedAt}</li>
        </ul>
      ) : null}
    </PosV2Shell>
  );
};
