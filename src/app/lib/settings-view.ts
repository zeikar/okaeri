/**
 * What the settings form shows and sends, as `/api/settings` carries it;
 * shared by the route and the page.
 */

export type SettingsView = {
  llm: {
    provider: "openai" | "local";
    /**
     * Where the model comes from. `unreadable`: it was saved, but the file or
     * the key in it can't be read, so it has to be entered again.
     */
    source: "settings" | "environment" | "none" | "unreadable";
    /** All the page learns of the key. */
    keyStored: boolean;
    /** This and the next two are a local server's, empty when unset. */
    baseURL: string;
    model: string;
    contextTokens: string;
  };
  /** Her folder's name. */
  character: string;
  /** The characters that can be picked. */
  characters: { id: string; name: string }[];
  /** "latitude,longitude", or empty. */
  location: string;
  /** Whether she has a model to talk with. */
  configured: boolean;
};

export type SettingsDraft = {
  /** Left out, her model stays as it is. */
  llm?:
    | {
        provider: "openai";
        /** Left out or empty, the stored one is kept. */
        apiKey?: string;
      }
    | {
        provider: "local";
        baseURL: string;
        model: string;
        contextTokens: string;
      };
  character: string;
  location: string;
};
