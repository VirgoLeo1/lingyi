package com.medical.app.ui.main

import androidx.fragment.app.Fragment
import androidx.fragment.app.FragmentActivity
import androidx.viewpager2.adapter.FragmentStateAdapter
import com.medical.app.ui.main.fragments.HistoryFragment
import com.medical.app.ui.main.fragments.MedicineFragment
import com.medical.app.ui.main.fragments.SettingsFragment
import com.medical.app.ui.main.fragments.WaterFragment

class MainPagerAdapter(fragmentActivity: FragmentActivity) : FragmentStateAdapter(fragmentActivity) {
    
    override fun getItemCount(): Int = 4
    
    override fun createFragment(position: Int): Fragment {
        return when (position) {
            0 -> MedicineFragment()
            1 -> WaterFragment()
            2 -> HistoryFragment()
            3 -> SettingsFragment()
            else -> MedicineFragment()
        }
    }
}