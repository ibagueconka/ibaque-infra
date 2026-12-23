/// <reference types="astro/client" />

declare global {
  namespace App {
    interface Locals {
      /** Usuario autenticado que inyecta el middleware (null en rutas públicas). */
      usuario: import("./lib/types").Usuario | null;
    }
  }
}

export {};
