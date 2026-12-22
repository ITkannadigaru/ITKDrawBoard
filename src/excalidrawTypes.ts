import type { ComponentProps } from "react";
import { Excalidraw } from "@excalidraw/excalidraw";

export type ExcalidrawAPI = Parameters<
  NonNullable<ComponentProps<typeof Excalidraw>["excalidrawAPI"]>
>[0];
