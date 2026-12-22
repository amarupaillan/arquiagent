"use client";

import { Component, type ReactNode } from "react";

import { Button } from "../ui/button";

interface Props {
  children: ReactNode;
  /** Vuelve a pedir la maqueta. */
  onRetry: () => void;
}

/**
 * Lo que falle en la maqueta se queda en su lugar: sin esto, abrirla sin conexión bota la mesa entera,
 * con lo que estaba escribiendo.
 */
export class SceneGuard extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className="flex h-full flex-col items-center justify-center gap-4 p-4 text-center text-lg"
      >
        <p>No pude abrir la maqueta. Puede ser la conexión. El plano sigue funcionando igual.</p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            this.props.onRetry();
            this.setState({ failed: false });
          }}
        >
          Volver a intentar
        </Button>
      </div>
    );
  }
}
