import type { Meta, StoryObj } from '@storybook/react'

import ArmorBar from './ArmorBar'


const meta: Meta<typeof ArmorBar> = {
  component: ArmorBar,
}

export default meta
type Story = StoryObj<typeof ArmorBar>

export const Primary: Story = {
  args: {
    armorValue: 10
  }
}
