import type * as React from 'react'

// Upstream let client mods (code downloaded from GitHub repositories) wrap these components.
// The NightLand client does not load third-party code, so this is a plain pass-through kept
// to avoid touching every component that is wrapped.
export type InjectUiPlace = string

export const withInjectableUi = <P extends object>(Component: React.ComponentType<P>, _place: InjectUiPlace) => Component
