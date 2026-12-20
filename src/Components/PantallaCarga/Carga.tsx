import {LoadingSkeleton} from "../../new/core/ui/LoadingSkeleton";
import React from "react";
import "./Carga.css";
import { Helmet, HelmetProvider } from "react-helmet-async";
export const Carga = () => {
  return (
    <HelmetProvider>
      <Helmet>
        <meta name="theme-color" content="#1F023F" />
      </Helmet>
      <div style={{ backgroundColor: "#6D01D1" }}>
        <LoadingSkeleton variant="inline" label="Preparando la aplicación" />
      </div>
    </HelmetProvider>
  );
};
