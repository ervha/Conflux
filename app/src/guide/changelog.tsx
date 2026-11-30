import entries from '../../changelog/entries.json';
import { ChangelogPage } from './ChangelogPage';
import { mountGuide } from './mountGuide';
import { releaseHistory } from './releaseHistory';

mountGuide(<ChangelogPage entries={releaseHistory.parse(entries)} />);
