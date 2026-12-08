export const DASHBOARD_ROOT_ID = 'dashboard-root';
export const THEME_STORAGE_KEY = 'dashboard-theme';

/**
 * Runs inside the Dashboard root before it paints: applies the remembered
 * theme so a light-theme reader never sees a dark flash. A fixed string with
 * no data in it.
 */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(t==='light'||t==='dark'){document.getElementById(${JSON.stringify(DASHBOARD_ROOT_ID)}).dataset.theme=t;}}catch(e){}})();`;
