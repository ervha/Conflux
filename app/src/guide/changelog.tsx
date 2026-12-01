import { ChangelogPage } from './ChangelogPage';
import { mountGuide } from './mountGuide';
import { releaseEntries } from './releaseHistory';

mountGuide(<ChangelogPage entries={releaseEntries} />, 'changelog');
