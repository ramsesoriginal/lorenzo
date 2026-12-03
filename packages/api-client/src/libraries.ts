import { fetchAllPages, type LorenzoClient, unwrap } from './index';

const WRITING_ROLES = ['owner', 'orga', 'author'];

/**
 * What a page knows of the libraries of the person: their names, for the words a page uses for where
 * it is, and what the person may write in them, for what is offered. All of it only decides what is
 * shown; the API decides every write. One directory is for one person: `forget` empties it when they
 * sign out, and it does so by itself on the `lorenzo:sign-out` event of a window.
 */
export function createLibraryDirectory(client: LorenzoClient) {
  const names = new Map<string, Promise<string | null>>();
  let managers: Promise<Set<string>> | undefined;
  let roles: Promise<Map<string, string>> | undefined;

  /** Every library the person can open, with their role in it. */
  async function myLibraries() {
    return fetchAllPages(async (page) =>
      unwrap(await client.GET('/tenants', { params: { query: { page, size: 100 } } })),
    );
  }

  function forget() {
    names.clear();
    managers = undefined;
    roles = undefined;
  }

  const target = globalThis as { addEventListener?: (type: string, listener: () => void) => void };
  target.addEventListener?.('lorenzo:sign-out', forget);

  return {
    forget,
    myLibraries,

    /** The library's name, or null: a name that cannot be read is left out, not an error. */
    libraryName(tenant: string) {
      let name = names.get(tenant);
      if (!name) {
        name = client
          .GET('/tenants/{tenant_id}', { params: { path: { tenant_id: tenant } } })
          .then((result) => (result.response.ok && result.data ? result.data.name : null))
          .catch(() => null);
        names.set(tenant, name);
      }
      return name;
    },

    /** Every library the person can open, by id, for a list that spans libraries. */
    async libraryNames() {
      const found = new Map<string, string>();
      try {
        for (const library of await myLibraries()) found.set(library.id, library.name);
      } catch {
        // Names are a label only.
      }
      return found;
    },

    /**
     * Whether the person may write the library's own things: an Owner, Organizer or Author, or a GM
     * of one of its campaigns.
     */
    async canManage(tenant: string) {
      managers ??= (async () => {
        const found = new Set<string>();
        try {
          for (const library of await myLibraries()) {
            if (WRITING_ROLES.includes(library.role)) found.add(library.id);
          }
          const managed = await unwrap(await client.GET('/me/managed'));
          for (const library of managed.tenants) {
            if (library.campaigns.some((campaign) => campaign.is_gm)) found.add(library.tenant_id);
          }
        } catch {
          // Without a role nothing to write is offered.
        }
        return found;
      })();
      return (await managers).has(tenant);
    },

    /** Whether the person is an Owner, Organizer or Author of the library (not a campaign's GM). */
    async canWriteIn(tenant: string) {
      roles ??= (async () => {
        const found = new Map<string, string>();
        try {
          for (const library of await myLibraries()) found.set(library.id, library.role);
        } catch {
          // Without a role, only what already exists is offered.
        }
        return found;
      })();
      return WRITING_ROLES.includes((await roles).get(tenant) ?? '');
    },

    /** Whether the person administers the library (an Owner or an Organizer). */
    async canAdminister(tenant: string) {
      try {
        return (await myLibraries()).some(
          (library) => library.id === tenant && ['owner', 'orga'].includes(library.role),
        );
      } catch {
        return false;
      }
    },
  };
}
