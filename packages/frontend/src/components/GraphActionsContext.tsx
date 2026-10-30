import { createContext, useContext } from "react";

export interface GraphActions {
  onSelectNode: (id: string) => void;
  onSelectEdge: (id: string) => void;
  onToggleCluster?: (clusterId: string) => void;
}

export const GraphActionsContext = createContext<GraphActions | null>(null);

export function useGraphActions(): GraphActions | null {
  return useContext(GraphActionsContext);
}
