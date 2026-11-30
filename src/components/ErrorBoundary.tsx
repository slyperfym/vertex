import { Component, type ErrorInfo, type ReactNode } from 'react'

interface State {
  failed: boolean
}

/** Keeps a render error in one view from blanking the whole app. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('View crashed', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="card mx-auto mt-16 flex max-w-md flex-col items-center gap-3 px-8 py-12 text-center">
        <h2 className="display text-2xl font-bold">Something broke on this page</h2>
        <p className="text-sm text-pretty" style={{ color: 'var(--muted)' }}>Your funds are safe. Reload the view and try again.</p>
        <button className="btn-primary mt-2" onClick={() => this.setState({ failed: false })}>Try again</button>
      </div>
    )
  }
}
