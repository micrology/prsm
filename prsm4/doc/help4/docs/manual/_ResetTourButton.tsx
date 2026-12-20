import React from 'react'

export function ResetTourButton() {
  const handleReset = () => {
    window.localStorage.setItem('doneIntro', 'false')
    if (window.opener) {
      window.opener.postMessage({ type: 'prsm-reset-tour' }, window.location.origin)
    }
  }

  return (
    <button
      type="button"
      onClick={handleReset}
      style={{
        padding: '2px',
        border: '1px solid #ccc',
        borderRadius: '4px',
        backgroundColor: 'rgb(0, 51, 112)',
        color: 'white',
        boxShadow: '0px 2px 3px rgba(0, 0, 0, 0.5)',
        cursor: 'pointer',
        fontSize: '12px',
        lineHeight: 1,
      }}
    >
      reset the tour
    </button>
  )
}
