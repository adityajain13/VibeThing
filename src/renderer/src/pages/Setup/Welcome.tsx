import React from 'react'

import icon from '@/assets/icon.png'
import Button from '@/ui/Button.js'

import styles from './Setup.module.css'

const Welcome: React.FC<{ onNext: () => void }> = ({ onNext }) => (
  <section className={`${styles.step} ${styles.centred}`}>
    <img src={icon} alt="" />
    <h1>Welcome to VibeThing</h1>
    <p>Five short steps get your CarThing and this PC working together.</p>
    <footer className={styles.footer}>
      <span />
      <div className={styles.actions}>
        <Button variant="primary" icon="arrow_forward" onClick={onNext}>
          Get started
        </Button>
      </div>
    </footer>
  </section>
)

export default Welcome
