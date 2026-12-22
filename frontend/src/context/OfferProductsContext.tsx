"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { OfferProduct } from "@/types/portal";

interface OfferProductsContextValue {
  products: OfferProduct[];
  setProducts: React.Dispatch<React.SetStateAction<OfferProduct[]>>;
  clearProducts: () => void;
}

const OfferProductsContext = createContext<OfferProductsContextValue | undefined>(undefined);

/**
 * Keeps the working Offer Card product list in browser memory only during the
 * active authenticated session. Automatically clears on logout, page refresh,
 * or tab close per V1 data-management rules.
 */
export function OfferProductsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [products, setProducts] = useState<OfferProduct[]>([]);

  useEffect(() => {
    if (!user) {
      setProducts([]);
    }
  }, [user]);

  useEffect(() => {
    if (products.length === 0) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [products.length]);

  const clearProducts = () => setProducts([]);

  return (
    <OfferProductsContext.Provider value={{ products, setProducts, clearProducts }}>
      {children}
    </OfferProductsContext.Provider>
  );
}

export function useOfferProducts() {
  const ctx = useContext(OfferProductsContext);
  if (!ctx) {
    throw new Error("useOfferProducts must be used inside OfferProductsProvider");
  }
  return ctx;
}
