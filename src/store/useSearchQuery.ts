import { create } from 'zustand';

interface SearchQueryState {
  query: string;
  setQuery: (query: string) => void;
}

/** Shared live search text so the sidebar input and the Buscar hero input stay in sync in real time. */
export const useSearchQuery = create<SearchQueryState>((set) => ({
  query: '',
  setQuery: (query) => set({ query }),
}));
