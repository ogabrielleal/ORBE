import { createElement, Suspense, type ComponentType } from 'react';
import { useSearchParams } from 'next/navigation';

export function initialSelection<T extends string>(options: readonly T[], fallback: T, value: string|null): T {
  return options.find(option=>option===value)??fallback;
}

// Next can render a new route before the address bar has changed. Use the router's
// query for that render, including when navigating between views of the same page.
export function withInitialView<T extends string>(options: readonly T[], fallback:T, Page:ComponentType<{initialView:T}>) {
  function SelectedView(){
    const view=initialSelection(options,fallback,useSearchParams().get('view'));
    return createElement(Page,{key:view,initialView:view});
  }
  return function RoutedPage(){
    return createElement(Suspense,{fallback:null},createElement(SelectedView));
  };
}
