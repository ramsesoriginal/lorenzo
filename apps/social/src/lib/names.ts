import { createLibraryDirectory } from '@lorenzo/api-client';
import { client } from './api';

// What this app knows of the person's libraries (@lorenzo/api-client): names for the words a page uses
// for where it is, and what the person may write. It decides what is offered; the API decides the write.
const libraries = createLibraryDirectory(client);

export const { libraryName, myLibraries, canManage, canAdminister } = libraries;
