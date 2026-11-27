/**
 * Keeps a rendering error in one island from leaving a blank space on the
 * page: the reader sees what went wrong and where to find the same figures.
 * React only catches render errors in class components.
 */
import { Component, type ReactNode } from 'react';
import { getI18n, type Lang } from '../../i18n/client';

interface Props {
  children: ReactNode;
  lang?: Lang;
  /** Names the part of the page, e.g. the chart title. */
  label?: string;
}

export default class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(`Could not display ${this.props.label ?? 'a section of the page'}`, error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { t, path } = getI18n(this.props.lang);
    return (
      <div role="alert" className="border-l-4 border-warning-500 bg-warning-50 p-4 font-sans-ed text-[14px] text-ed-ink">
        {this.props.label && <p className="m-0 mb-1 font-semibold">{this.props.label}</p>}
        <p className="m-0">
          {t('island.error')} <a href={path('/data/')}>{t('nav.openData')}</a>
        </p>
      </div>
    );
  }
}
