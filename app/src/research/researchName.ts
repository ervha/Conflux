const RESEARCH_NAME_KEY = 'conflux.research.name.v1';

export function loadResearchName() {
  try {
    return localStorage.getItem(RESEARCH_NAME_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function saveResearchName(name: string) {
  try {
    localStorage.setItem(RESEARCH_NAME_KEY, name);
    return true;
  } catch {
    return false;
  }
}
