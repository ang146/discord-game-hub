// Persistence boundary. The application is the only writer and determines the authenticated account.
export interface SpectatorSharingStore {
  load(): Iterable<string>;
  save(enabledUsers: ReadonlySet<string>): void;
}
