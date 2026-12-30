import React from 'react'

import styles from './ui.module.css'

/** A small busy indicator; the text beside it says what is happening */
const Spinner: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <span className={styles.spinner} style={{ width: size, height: size }} aria-hidden="true" />
)

export default Spinner
