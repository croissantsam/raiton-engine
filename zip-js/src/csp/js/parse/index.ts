import { host as zipHost } from 'zip:host';
import { installPolicy } from './policy';
import { installInline } from './inline';
import { installChecks } from './checks';
import { installHandlers } from './handlers';
import { installEval } from './eval';
import { installEvents } from './events';

const flag = zipHost as unknown as { __zipCSPClasses?: boolean };
if (flag.__zipCSPClasses !== true) {
  flag.__zipCSPClasses = true;
  installPolicy();
  installInline();
  installChecks();
  installHandlers();
  installEval();
  installEvents();
}
