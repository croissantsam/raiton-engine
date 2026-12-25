// Entry point of the FormData bundle. Installs once per realm, in the original
// order: the submit hook, the FormData prototype and class, then the events.
import { host as zipHost } from 'zip:host';
import { installSubmit } from './submit';
import { installFormData } from './formdata-prototype';
import { installEvents } from './events';

const flag = zipHost as unknown as { __zipFormDataClasses?: boolean };
if (flag.__zipFormDataClasses !== true) {
  flag.__zipFormDataClasses = true;
  installSubmit();
  installFormData();
  installEvents();
}
