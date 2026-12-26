import React, { createContext, useContext, useMemo, useState } from 'react';
import { APP_THEME } from './tokens';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
    const [mode, setMode] = useState('light');

    const toggleMode = () => {
        setMode((prev) => (prev === 'dark' ? 'light' : 'dark'));
    };

    const value = useMemo(
        () => ({
            mode,
            setMode,
            toggleMode,
            colors: APP_THEME.modes[mode],
            spacing: APP_THEME.spacing,
            radii: APP_THEME.radii,
        }),
        [mode]
    );

    return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme() {
    const ctx = useContext(ThemeContext);
    if (!ctx) throw new Error('useAppTheme must be used inside ThemeProvider');
    return ctx;
}