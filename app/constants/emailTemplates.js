/**
 * Pre-configured Shopify Flow HTML Email Templates
 * Stored statically so merchants get instant access upon app installation.
 */

export const EMAIL_HTML_TEMPLATES = {
  back_in_stock: {
    id: "back_in_stock",
    title: "1. Notify customers when a product in their wishlist is back in stock",
    description: "Use this HTML template in Shopify Email for the 'Wishlist Back in Stock' flow trigger.",
    html: `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f9f9f9; width: 100%; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;">
    <tr>
        <td align="center" style="padding: 20px 0;">
            
            <table cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; box-shadow: 0 4px 15px rgba(0,0,0,0.05);">
                
                <!-- HEADER -->
                <tr>
                    <td style="padding: 15px 20px 0; text-align: center;">
                        <a href="{{ shop.url }}" style="text-decoration: none; color: #1a1a1a;">
                            {% if customer.metafields.wishlist.shop_logo != blank and customer.metafields.wishlist.shop_logo != "https://cdn.shopify.com/s/assets/no-image.gif" %}
                                <img src="{{ customer.metafields.wishlist.shop_logo }}" alt="{{ shop.name }}" style="max-width: 180px; height: auto; display: block; margin: 0 auto;">
                            {% else %}
                                <h2 style="margin: 0; font-family: 'Georgia', serif; font-size: 24px; text-transform: uppercase;">{{ shop.name }}</h2>
                            {% endif %}
                        </a>
                    </td>
                </tr>

                <!-- NAV LINKS -->
                <tr>
                    <td style="padding: 5px 20px 20px; text-align: center;">
                        {% if customer.metafields.wishlist.hnav1_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav1_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav1_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav2_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav2_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav2_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav3_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav3_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav3_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav4_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav4_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav4_l }}</a>
                        {% endif %}
                    </td>
                </tr>

                <!-- HERO SECTION (DARK) -->
                <tr>
                    <td style="background-color: #1a1a1a; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee; border-bottom: 1px solid #eeeeee;">
                        <div style="display: inline-block; padding: 6px 16px; border: 1px solid #d4af37; color: #d4af37; font-size: 10px; text-transform: uppercase; letter-spacing: 3px; margin-bottom: 20px; border-radius: 30px; font-weight: bold;">Good News</div>
                        <h1 style="margin: 0 0 20px 0; font-family: 'Georgia', serif; font-size: 36px; color: #ffffff; letter-spacing: 3px; text-transform: uppercase; text-shadow: 1px 1px 2px rgba(0,0,0,0.5);">BACK IN STOCK</h1>
                        <p style="margin: 0; font-size: 16px; color: #ffffff; line-height: 1.7; max-width: 420px; margin-left: auto; margin-right: auto;">The piece you've been waiting for has finally arrived. Shop now before it sells out again.</p>
                    </td>
                </tr>

                <!-- FEATURED PRODUCT -->
                <tr>
                    <td style="padding: 50px 40px; text-align: center;">
                        <a href="{{ customer.metafields.wishlist.product_url }}" style="text-decoration: none;">
                            <img src="{{ customer.metafields.wishlist.product_image }}" alt="{{ customer.metafields.wishlist.product_title }}" style="max-width: 300px; max-height: 400px; object-fit: cover; width: 100%; height: auto; margin-bottom: 25px; border-radius: 4px; display: block; margin-left: auto; margin-right: auto;">
                        </a>
                        
                        <h2 style="margin: 0 0 16px 0; font-family: 'Georgia', serif; font-size: 26px; color: #1a1a1a;">{{ customer.metafields.wishlist.product_title }}</h2>
                        
                        <!-- Available Now Alert Box -->
                        <div style="background-color: #fffdf0; border: 1px solid #f6e5c0; padding: 12px 20px; border-radius: 4px; display: inline-block; margin-bottom: 25px;">
                            <div style="color: #b8860b; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 4px;">Available Now</div>
                            <div style="color: #b8860b; font-size: 14px; font-style: italic; font-family: 'Georgia', serif;">Ready to Ship</div>
                        </div>

                        <!-- Pricing -->
                        <div style="margin-bottom: 30px;">
                            <span style="color: #1a1a1a; font-size: 24px; font-weight: bold;">\${{ customer.metafields.wishlist.new_price | default: customer.metafields.wishlist.old_price | default: "0.00" }}</span>
                        </div>
                        
                        <!-- CTA -->
                        <a href="{{ customer.metafields.wishlist.product_url }}" style="display: inline-block; padding: 16px 40px; background-color: #1a1a1a; color: #ffffff; font-size: 14px; text-transform: uppercase; letter-spacing: 2px; text-decoration: none; border-radius: 2px; font-weight: bold;">Shop Now</a>
                    </td>
                </tr>

                <!-- DIVIDER -->
                <tr>
                    <td style="padding: 0 40px;">
                        <table width="100%" cellpadding="0" cellspacing="0" border="0">
                            <tr><td style="border-top: 1px solid #eeeeee; height: 1px; line-height: 1px;">&nbsp;</td></tr>
                        </table>
                    </td>
                </tr>

                <!-- FOOTER -->
                <tr>
                    <td style="background-color: #fafafa; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee;">
                        
                        <!-- Social Links -->
                        <div style="margin-bottom: 20px;">
                            {% if customer.metafields.wishlist.social_facebook != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_facebook }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/733/733547.png" alt="Facebook" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_instagram != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_instagram }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/2111/2111463.png" alt="Instagram" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_youtube != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_youtube }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/1384/1384060.png" alt="YouTube" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_twitter != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_twitter }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/5969/5969020.png" alt="X/Twitter" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_pinterest != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_pinterest }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/145/145808.png" alt="Pinterest" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                        </div>

                        <p style="margin: 0 0 15px 0; font-size: 12px; color: #888888; line-height: 1.8;">
                            You're receiving this email because you asked to be notified when items are back in stock at <strong>{{ shop.name }}</strong>.
                        </p>
                        
                        <div style="font-size: 12px; color: #666666;">
                            {% if customer.metafields.wishlist.fnav1_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav1_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav1_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav2_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav2_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav2_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav3_l != blank %}
                                {% if customer.metafields.wishlist.fnav3_u != '#' %}
                                <a href="{{ customer.metafields.wishlist.fnav3_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav3_l }}</a>
                                {% else %}
                                <span style="margin: 0 8px;">{{ unsubscribe_link }}</span>
                                {% endif %}
                            {% endif %}
                        </div>
                    </td>
                </tr>

            </table>
            
        </td>
    </tr>
</table>
{{ open_tracking_block }}`
  },
  reminder_24h: {
    id: "reminder_24h",
    title: "2. Send a reminder email 24 hours after an item is added to a wishlist",
    description: "Use this HTML template for 24 Hours Wishlist Reminder Flow.",
    html: `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f9f9f9; width: 100%; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;">
    <tr>
        <td align="center" style="padding: 20px 0;">
            
            <table cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; box-shadow: 0 4px 15px rgba(0,0,0,0.05);">
                
                <!-- HEADER -->
                <tr>
                    <td style="padding: 15px 20px 0; text-align: center;">
                        <a href="{{ shop.url }}" style="text-decoration: none; color: #1a1a1a;">
                            {% if customer.metafields.wishlist.shop_logo != blank and customer.metafields.wishlist.shop_logo != "https://cdn.shopify.com/s/assets/no-image.gif" %}
                                <img src="{{ customer.metafields.wishlist.shop_logo }}" alt="{{ shop.name }}" style="max-width: 180px; height: auto; display: block; margin: 0 auto;">
                            {% else %}
                                <h2 style="margin: 0; font-family: 'Georgia', serif; font-size: 24px; text-transform: uppercase;">{{ shop.name }}</h2>
                            {% endif %}
                        </a>
                    </td>
                </tr>

                <!-- NAV LINKS -->
                <tr>
                    <td style="padding: 5px 20px 20px; text-align: center;">
                        {% if customer.metafields.wishlist.hnav1_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav1_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav1_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav2_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav2_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav2_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav3_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav3_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav3_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav4_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav4_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav4_l }}</a>
                        {% endif %}
                    </td>
                </tr>

                <!-- HERO SECTION (DARK) -->
                <tr>
                    <td style="background-color: #1a1a1a; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee; border-bottom: 1px solid #eeeeee;">
                        <div style="display: inline-block; padding: 6px 16px; border: 1px solid #d4af37; color: #d4af37; font-size: 10px; text-transform: uppercase; letter-spacing: 3px; margin-bottom: 20px; border-radius: 30px; font-weight: bold;">STILL THINKING?</div>
                        <h1 style="margin: 0 0 20px 0; font-family: 'Georgia', serif; font-size: 36px; color: #ffffff; letter-spacing: 3px; text-transform: uppercase; text-shadow: 1px 1px 2px rgba(0,0,0,0.5);">YOUR WISHLIST</h1>
                        <p style="margin: 0; font-size: 16px; color: #ffffff; line-height: 1.7; max-width: 420px; margin-left: auto; margin-right: auto;">You've got great taste! We noticed you left a few items saved. Take another look and treat yourself before they're gone.</p>
                    </td>
                </tr>

                <!-- FEATURED PRODUCT -->
                <tr>
                    <td style="padding: 50px 40px; text-align: center;">
                        <a href="{{ customer.metafields.wishlist.product_url }}" style="text-decoration: none;">
                            <img src="{{ customer.metafields.wishlist.product_image }}" alt="{{ customer.metafields.wishlist.product_title }}" style="max-width: 300px; max-height: 400px; object-fit: cover; width: 100%; height: auto; margin-bottom: 25px; border-radius: 4px; display: block; margin-left: auto; margin-right: auto;">
                        </a>
                        
                        <h2 style="margin: 0 0 16px 0; font-family: 'Georgia', serif; font-size: 26px; color: #1a1a1a;">{{ customer.metafields.wishlist.product_title }}</h2>
                        
                        <!-- Saved For You Alert Box -->
                        <div style="background-color: #fffaf9; border: 1px solid #fbdcdb; padding: 12px 20px; border-radius: 4px; display: inline-block; margin-bottom: 25px;">
                            <div style="color: #b02a2a; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 4px;">Saved For You</div>
                            <div style="color: #b02a2a; font-size: 14px; font-style: italic; font-family: 'Georgia', serif;">Ready to Checkout</div>
                        </div>

                        <!-- Pricing -->
                        <div style="margin-bottom: 30px;">
                            <span style="color: #1a1a1a; font-size: 24px; font-weight: bold;">\${{ customer.metafields.wishlist.new_price | default: customer.metafields.wishlist.old_price | default: "0.00" }}</span>
                        </div>
                        
                        <!-- CTA -->
                        <a href="{{ shop.url }}/pages/wishlist" style="display: inline-block; padding: 16px 40px; background-color: #1a1a1a; color: #ffffff; font-size: 14px; text-transform: uppercase; letter-spacing: 2px; text-decoration: none; border-radius: 2px; font-weight: bold;">View My Wishlist</a>
                    </td>
                </tr>

                <!-- DIVIDER -->
                <tr>
                    <td style="padding: 0 40px;">
                        <table width="100%" cellpadding="0" cellspacing="0" border="0">
                            <tr><td style="border-top: 1px solid #eeeeee; height: 1px; line-height: 1px;">&nbsp;</td></tr>
                        </table>
                    </td>
                </tr>

                <!-- FOOTER -->
                <tr>
                    <td style="background-color: #fafafa; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee;">
                        
                        <!-- Social Links -->
                        <div style="margin-bottom: 20px;">
                            {% if customer.metafields.wishlist.social_facebook != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_facebook }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/733/733547.png" alt="Facebook" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_instagram != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_instagram }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/2111/2111463.png" alt="Instagram" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_youtube != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_youtube }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/1384/1384060.png" alt="YouTube" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_twitter != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_twitter }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/5969/5969020.png" alt="X/Twitter" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_pinterest != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_pinterest }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/145/145808.png" alt="Pinterest" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                        </div>

                        <p style="margin: 0 0 15px 0; font-size: 12px; color: #888888; line-height: 1.8;">
                            You're receiving this email because you saved items to your wishlist at <strong>{{ shop.name }}</strong>.
                        </p>
                        
                        <div style="font-size: 12px; color: #666666;">
                            {% if customer.metafields.wishlist.fnav1_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav1_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav1_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav2_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav2_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav2_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav3_l != blank %}
                                {% if customer.metafields.wishlist.fnav3_u != '#' %}
                                <a href="{{ customer.metafields.wishlist.fnav3_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav3_l }}</a>
                                {% else %}
                                <span style="margin: 0 8px;">{{ unsubscribe_link }}</span>
                                {% endif %}
                            {% endif %}
                        </div>
                    </td>
                </tr>

            </table>
            
        </td>
    </tr>
</table>
{{ open_tracking_block }}`
  },
  reminder_3d: {
    id: "reminder_3d",
    title: "3. Send a reminder email 3 days after an item is added to a wishlist",
    description: "Use this HTML template for 3 Days Wishlist Reminder Flow.",
    html: `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f9f9f9; width: 100%; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;">
    <tr>
        <td align="center" style="padding: 20px 0;">
            
            <table cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; box-shadow: 0 4px 15px rgba(0,0,0,0.05);">
                
                <!-- HEADER -->
                <tr>
                    <td style="padding: 15px 20px 0; text-align: center;">
                        <a href="{{ shop.url }}" style="text-decoration: none; color: #1a1a1a;">
                            {% if customer.metafields.wishlist.shop_logo != blank and customer.metafields.wishlist.shop_logo != "https://cdn.shopify.com/s/assets/no-image.gif" %}
                                <img src="{{ customer.metafields.wishlist.shop_logo }}" alt="{{ shop.name }}" style="max-width: 180px; height: auto; display: block; margin: 0 auto;">
                            {% else %}
                                <h2 style="margin: 0; font-family: 'Georgia', serif; font-size: 24px; text-transform: uppercase;">{{ shop.name }}</h2>
                            {% endif %}
                        </a>
                    </td>
                </tr>

                <!-- NAV LINKS -->
                <tr>
                    <td style="padding: 5px 20px 20px; text-align: center;">
                        {% if customer.metafields.wishlist.hnav1_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav1_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav1_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav2_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav2_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav2_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav3_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav3_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav3_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav4_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav4_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav4_l }}</a>
                        {% endif %}
                    </td>
                </tr>

                <!-- HERO SECTION (DARK) -->
                <tr>
                    <td style="background-color: #1a1a1a; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee; border-bottom: 1px solid #eeeeee;">
                        <div style="display: inline-block; padding: 6px 16px; border: 1px solid #d4af37; color: #d4af37; font-size: 10px; text-transform: uppercase; letter-spacing: 3px; margin-bottom: 20px; border-radius: 30px; font-weight: bold;">DON'T MISS OUT</div>
                        <h1 style="margin: 0 0 20px 0; font-family: 'Georgia', serif; font-size: 36px; color: #ffffff; letter-spacing: 3px; text-transform: uppercase; text-shadow: 1px 1px 2px rgba(0,0,0,0.5);">STILL ON YOUR MIND?</h1>
                        <p style="margin: 0; font-size: 16px; color: #ffffff; line-height: 1.7; max-width: 420px; margin-left: auto; margin-right: auto;">The items in your wishlist are waiting for you, but they won't last forever. Grab your favorites now while they are still available.</p>
                    </td>
                </tr>

                <!-- FEATURED PRODUCT -->
                <tr>
                    <td style="padding: 50px 40px; text-align: center;">
                        <a href="{{ customer.metafields.wishlist.product_url }}" style="text-decoration: none;">
                            <img src="{{ customer.metafields.wishlist.product_image }}" alt="{{ customer.metafields.wishlist.product_title }}" style="max-width: 300px; max-height: 400px; object-fit: cover; width: 100%; height: auto; margin-bottom: 25px; border-radius: 4px; display: block; margin-left: auto; margin-right: auto;">
                        </a>
                        
                        <h2 style="margin: 0 0 16px 0; font-family: 'Georgia', serif; font-size: 26px; color: #1a1a1a;">{{ customer.metafields.wishlist.product_title }}</h2>
                        
                        <!-- Saved For You Alert Box -->
                        <div style="background-color: #fffaf9; border: 1px solid #fbdcdb; padding: 12px 20px; border-radius: 4px; display: inline-block; margin-bottom: 25px;">
                            <div style="color: #b02a2a; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 4px;">Saved For You</div>
                            <div style="color: #b02a2a; font-size: 14px; font-style: italic; font-family: 'Georgia', serif;">Ready to Checkout</div>
                        </div>

                        <!-- Pricing -->
                        <div style="margin-bottom: 30px;">
                            <span style="color: #1a1a1a; font-size: 24px; font-weight: bold;">\${{ customer.metafields.wishlist.new_price | default: customer.metafields.wishlist.old_price | default: "0.00" }}</span>
                        </div>
                        
                        <!-- CTA -->
                        <a href="{{ shop.url }}/pages/wishlist" style="display: inline-block; padding: 16px 40px; background-color: #1a1a1a; color: #ffffff; font-size: 14px; text-transform: uppercase; letter-spacing: 2px; text-decoration: none; border-radius: 2px; font-weight: bold;">View My Wishlist</a>
                    </td>
                </tr>

                <!-- DIVIDER -->
                <tr>
                    <td style="padding: 0 40px;">
                        <table width="100%" cellpadding="0" cellspacing="0" border="0">
                            <tr><td style="border-top: 1px solid #eeeeee; height: 1px; line-height: 1px;">&nbsp;</td></tr>
                        </table>
                    </td>
                </tr>

                <!-- FOOTER -->
                <tr>
                    <td style="background-color: #fafafa; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee;">
                        
                        <!-- Social Links -->
                        <div style="margin-bottom: 20px;">
                            {% if customer.metafields.wishlist.social_facebook != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_facebook }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/733/733547.png" alt="Facebook" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_instagram != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_instagram }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/2111/2111463.png" alt="Instagram" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_youtube != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_youtube }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/1384/1384060.png" alt="YouTube" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_twitter != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_twitter }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/5969/5969020.png" alt="X/Twitter" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_pinterest != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_pinterest }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/145/145808.png" alt="Pinterest" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                        </div>

                        <p style="margin: 0 0 15px 0; font-size: 12px; color: #888888; line-height: 1.8;">
                            You're receiving this email because you saved items to your wishlist at <strong>{{ shop.name }}</strong>.
                        </p>
                        
                        <div style="font-size: 12px; color: #666666;">
                            {% if customer.metafields.wishlist.fnav1_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav1_l }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav1_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav2_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav2_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav2_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav3_l != blank %}
                                {% if customer.metafields.wishlist.fnav3_u != '#' %}
                                <a href="{{ customer.metafields.wishlist.fnav3_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav3_l }}</a>
                                {% else %}
                                <span style="margin: 0 8px;">{{ unsubscribe_link }}</span>
                                {% endif %}
                            {% endif %}
                        </div>
                    </td>
                </tr>

            </table>
            
        </td>
    </tr>
</table>
{{ open_tracking_block }}`
  },
  reminder_7d: {
    id: "reminder_7d",
    title: "4. Send a reminder email 7 days after an item is added to a wishlist",
    description: "Use this HTML template for 7 Days Wishlist Reminder Flow.",
    html: `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f9f9f9; width: 100%; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;">
    <tr>
        <td align="center" style="padding: 20px 0;">
            
            <table cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; box-shadow: 0 4px 15px rgba(0,0,0,0.05);">
                
                <!-- HEADER -->
                <tr>
                    <td style="padding: 15px 20px 0; text-align: center;">
                        <a href="{{ shop.url }}" style="text-decoration: none; color: #1a1a1a;">
                            {% if customer.metafields.wishlist.shop_logo != blank and customer.metafields.wishlist.shop_logo != "https://cdn.shopify.com/s/assets/no-image.gif" %}
                                <img src="{{ customer.metafields.wishlist.shop_logo }}" alt="{{ shop.name }}" style="max-width: 180px; height: auto; display: block; margin: 0 auto;">
                            {% else %}
                                <h2 style="margin: 0; font-family: 'Georgia', serif; font-size: 24px; text-transform: uppercase;">{{ shop.name }}</h2>
                            {% endif %}
                        </a>
                    </td>
                </tr>

                <!-- NAV LINKS -->
                <tr>
                    <td style="padding: 5px 20px 20px; text-align: center;">
                        {% if customer.metafields.wishlist.hnav1_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav1_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav1_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav2_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav2_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav2_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav3_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav3_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav3_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav4_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav4_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav4_l }}</a>
                        {% endif %}
                    </td>
                </tr>

                <!-- HERO SECTION (DARK) -->
                <tr>
                    <td style="background-color: #1a1a1a; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee; border-bottom: 1px solid #eeeeee;">
                        <div style="display: inline-block; padding: 6px 16px; border: 1px solid #d4af37; color: #d4af37; font-size: 10px; text-transform: uppercase; letter-spacing: 3px; margin-bottom: 20px; border-radius: 30px; font-weight: bold;">FINAL REMINDER</div>
                        <h1 style="margin: 0 0 20px 0; font-family: 'Georgia', serif; font-size: 36px; color: #ffffff; letter-spacing: 3px; text-transform: uppercase; text-shadow: 1px 1px 2px rgba(0,0,0,0.5);">LAST CHANCE</h1>
                        <p style="margin: 0; font-size: 16px; color: #ffffff; line-height: 1.7; max-width: 420px; margin-left: auto; margin-right: auto;">It's been a week! Your saved items are selling fast and we can't guarantee they'll stay in stock. Secure your wishlist before it's too late.</p>
                    </td>
                </tr>

                <!-- FEATURED PRODUCT -->
                <tr>
                    <td style="padding: 50px 40px; text-align: center;">
                        <a href="{{ customer.metafields.wishlist.product_url }}" style="text-decoration: none;">
                            <img src="{{ customer.metafields.wishlist.product_image }}" alt="{{ customer.metafields.wishlist.product_title }}" style="max-width: 300px; max-height: 400px; object-fit: cover; width: 100%; height: auto; margin-bottom: 25px; border-radius: 4px; display: block; margin-left: auto; margin-right: auto;">
                        </a>
                        
                        <h2 style="margin: 0 0 16px 0; font-family: 'Georgia', serif; font-size: 26px; color: #1a1a1a;">{{ customer.metafields.wishlist.product_title }}</h2>
                        
                        <!-- Saved For You Alert Box -->
                        <div style="background-color: #fffaf9; border: 1px solid #fbdcdb; padding: 12px 20px; border-radius: 4px; display: inline-block; margin-bottom: 25px;">
                            <div style="color: #b02a2a; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 4px;">Saved For You</div>
                            <div style="color: #b02a2a; font-size: 14px; font-style: italic; font-family: 'Georgia', serif;">Ready to Checkout</div>
                        </div>

                        <!-- Pricing -->
                        <div style="margin-bottom: 30px;">
                            <span style="color: #1a1a1a; font-size: 24px; font-weight: bold;">\${{ customer.metafields.wishlist.new_price | default: customer.metafields.wishlist.old_price | default: "0.00" }}</span>
                        </div>
                        
                        <!-- CTA -->
                        <a href="{{ shop.url }}/pages/wishlist" style="display: inline-block; padding: 16px 40px; background-color: #1a1a1a; color: #ffffff; font-size: 14px; text-transform: uppercase; letter-spacing: 2px; text-decoration: none; border-radius: 2px; font-weight: bold;">View My Wishlist</a>
                    </td>
                </tr>

                <!-- DIVIDER -->
                <tr>
                    <td style="padding: 0 40px;">
                        <table width="100%" cellpadding="0" cellspacing="0" border="0">
                            <tr><td style="border-top: 1px solid #eeeeee; height: 1px; line-height: 1px;">&nbsp;</td></tr>
                        </table>
                    </td>
                </tr>

                <!-- FOOTER -->
                <tr>
                    <td style="background-color: #fafafa; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee;">
                        
                        <!-- Social Links -->
                        <div style="margin-bottom: 20px;">
                            {% if customer.metafields.wishlist.social_facebook != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_facebook }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/733/733547.png" alt="Facebook" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_instagram != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_instagram }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/2111/2111463.png" alt="Instagram" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_youtube != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_youtube }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/1384/1384060.png" alt="YouTube" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_twitter != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_twitter }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/5969/5969020.png" alt="X/Twitter" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_pinterest != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_pinterest }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/145/145808.png" alt="Pinterest" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                        </div>

                        <p style="margin: 0 0 15px 0; font-size: 12px; color: #888888; line-height: 1.8;">
                            You're receiving this email because you saved items to your wishlist at <strong>{{ shop.name }}</strong>.
                        </p>
                        
                        <div style="font-size: 12px; color: #666666;">
                            {% if customer.metafields.wishlist.fnav1_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav1_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav1_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav2_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav2_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav2_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav3_l != blank %}
                                {% if customer.metafields.wishlist.fnav3_u != '#' %}
                                <a href="{{ customer.metafields.wishlist.fnav3_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav3_l }}</a>
                                {% else %}
                                <span style="margin: 0 8px;">{{ unsubscribe_link }}</span>
                                {% endif %}
                            {% endif %}
                        </div>
                    </td>
                </tr>

            </table>
            
        </td>
    </tr>
</table>
{{ open_tracking_block }}`
  },
  out_of_stock: {
    id: "out_of_stock",
    title: "5. Notify customers when a product in their wishlist goes out of stock",
    description: "Use this HTML template for Wishlist Out of Stock Alert Flow.",
    html: `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f9f9f9; width: 100%; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;">
    <tr>
        <td align="center" style="padding: 20px 0;">
            
            <table cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; box-shadow: 0 4px 15px rgba(0,0,0,0.05);">
                
                <!-- HEADER -->
                <tr>
                    <td style="padding: 15px 20px 0; text-align: center;">
                        <a href="{{ shop.url }}" style="text-decoration: none; color: #1a1a1a;">
                            {% if customer.metafields.wishlist.shop_logo != blank and customer.metafields.wishlist.shop_logo != "https://cdn.shopify.com/s/assets/no-image.gif" %}
                                <img src="{{ customer.metafields.wishlist.shop_logo }}" alt="{{ shop.name }}" style="max-width: 180px; height: auto; display: block; margin: 0 auto;">
                            {% else %}
                                <h2 style="margin: 0; font-family: 'Georgia', serif; font-size: 24px; text-transform: uppercase;">{{ shop.name }}</h2>
                            {% endif %}
                        </a>
                    </td>
                </tr>

                <!-- NAV LINKS -->
                <tr>
                    <td style="padding: 5px 20px 20px; text-align: center;">
                        {% if customer.metafields.wishlist.hnav1_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav1_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav1_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav2_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav2_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav2_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav3_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav3_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav3_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav4_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav4_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav4_l }}</a>
                        {% endif %}
                    </td>
                </tr>

                <!-- HERO SECTION (DARK, LEFT ALIGNED) -->
                <tr>
                    <td style="background-color: #1a1a1a; padding: 60px 40px; text-align: left; border-top: 1px solid #eeeeee; border-bottom: 1px solid #eeeeee;">
                        <div style="display: inline-block; padding: 6px 16px; border: 1px solid #555555; color: #b3a394; font-size: 10px; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 30px; border-radius: 30px;">Inventory Update</div>
                        
                        <h1 style="margin: 0 0 20px 0; font-family: 'Georgia', serif; font-size: 42px; color: #ffffff; letter-spacing: 1px; line-height: 1.2;">
                            We're<br>
                            <span style="font-style: italic; color: #d4bba3;">Heartbroken</span><br>
                            Too.
                        </h1>
                        
                        <p style="margin: 0; font-size: 16px; color: #cccccc; line-height: 1.6; max-width: 400px;">
                            The piece you've been eyeing is officially out of stock.<br>
                            Good things go fast, but better things are always coming.
                        </p>
                    </td>
                </tr>

                <!-- FEATURED PRODUCT (TWO COLUMNS) -->
                <tr>
                    <td style="padding: 40px;">
                        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f7f5f2; padding: 30px; border-radius: 4px;">
                            <tr>
                                <!-- LEFT COLUMN: Image -->
                                <td width="40%" valign="middle" style="padding-right: 30px;">
                                    <a href="{{ customer.metafields.wishlist.product_url }}" style="text-decoration: none;">
                                        <img src="{{ customer.metafields.wishlist.product_image }}" alt="{{ customer.metafields.wishlist.product_title }}" style="max-width: 100%; height: auto; display: block; filter: grayscale(100%); opacity: 0.9;">
                                    </a>
                                </td>
                                
                                <!-- RIGHT COLUMN: Details -->
                                <td width="60%" valign="middle" style="text-align: left;">
                                    <h2 style="margin: 0 0 10px 0; font-family: 'Georgia', serif; font-size: 24px; color: #1a1a1a; line-height: 1.3;">{{ customer.metafields.wishlist.product_title }}</h2>
                                    
                                    <div style="color: #a09385; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 25px;">Sold Out</div>
                                    
                                    <a href="{{ shop.url }}" style="display: inline-block; padding: 14px 24px; background-color: #1a1a1a; color: #ffffff; font-size: 12px; text-transform: uppercase; letter-spacing: 1.5px; text-decoration: none; font-weight: bold;">Notify Me When Available</a>
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>

                <!-- DIVIDER -->
                <tr>
                    <td style="padding: 0 40px;">
                        <table width="100%" cellpadding="0" cellspacing="0" border="0">
                            <tr><td style="border-top: 1px solid #eeeeee; height: 1px; line-height: 1px;">&nbsp;</td></tr>
                        </table>
                    </td>
                </tr>

                <!-- FOOTER -->
                <tr>
                    <td style="background-color: #fafafa; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee;">
                        
                        <!-- Social Links -->
                        <div style="margin-bottom: 20px;">
                            {% if customer.metafields.wishlist.social_facebook != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_facebook }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/733/733547.png" alt="Facebook" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_instagram != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_instagram }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/2111/2111463.png" alt="Instagram" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_youtube != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_youtube }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/1384/1384060.png" alt="YouTube" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_twitter != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_twitter }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/5969/5969020.png" alt="X/Twitter" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_pinterest != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_pinterest }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/145/145808.png" alt="Pinterest" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                        </div>

                        <p style="margin: 0 0 15px 0; font-size: 12px; color: #888888; line-height: 1.8;">
                            You're receiving this email because you asked to be notified about updates for items on your wishlist at <strong>{{ shop.name }}</strong>.
                        </p>
                        
                        <div style="font-size: 12px; color: #666666;">
                            {% if customer.metafields.wishlist.fnav1_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav1_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav1_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav2_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav2_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav2_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav3_l != blank %}
                                {% if customer.metafields.wishlist.fnav3_u != '#' %}
                                <a href="{{ customer.metafields.wishlist.fnav3_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav3_l }}</a>
                                {% else %}
                                <span style="margin: 0 8px;">{{ unsubscribe_link }}</span>
                                {% endif %}
                            {% endif %}
                        </div>
                    </td>
                </tr>

            </table>
            
        </td>
    </tr>
</table>
{{ open_tracking_block }}`
  },
  low_stock: {
    id: "low_stock",
    title: "6. Notify customers when a product in their wishlist is low on stock",
    description: "Use this HTML template for Wishlist Low Stock Alert Flow.",
    html: `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f9f9f9; width: 100%; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;">
    <tr>
        <td align="center" style="padding: 20px 0;">
            
            <table cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; box-shadow: 0 4px 15px rgba(0,0,0,0.05);">
                
                <!-- HEADER -->
                <tr>
                    <td style="padding: 15px 20px 0; text-align: center;">
                        <a href="{{ shop.url }}" style="text-decoration: none; color: #1a1a1a;">
                            {% if customer.metafields.wishlist.shop_logo != blank and customer.metafields.wishlist.shop_logo != "https://cdn.shopify.com/s/assets/no-image.gif" %}
                                <img src="{{ customer.metafields.wishlist.shop_logo }}" alt="{{ shop.name }}" style="max-width: 180px; height: auto; display: block; margin: 0 auto;">
                            {% else %}
                                <h2 style="margin: 0; font-family: 'Georgia', serif; font-size: 24px; text-transform: uppercase;">{{ shop.name }}</h2>
                            {% endif %}
                        </a>
                    </td>
                </tr>

                <!-- NAV LINKS -->
                <tr>
                    <td style="padding: 5px 20px 20px; text-align: center;">
                        {% if customer.metafields.wishlist.hnav1_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav1_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav1_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav2_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav2_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav2_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav3_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav3_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav3_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav4_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav4_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav4_l }}</a>
                        {% endif %}
                    </td>
                </tr>

                <!-- HERO SECTION (DARK) -->
                <tr>
                    <td style="background-color: #1a1a1a; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee; border-bottom: 1px solid #eeeeee;">
                        <div style="display: inline-block; padding: 6px 16px; border: 1px solid #d4af37; color: #d4af37; font-size: 10px; text-transform: uppercase; letter-spacing: 3px; margin-bottom: 20px; border-radius: 30px; font-weight: bold;">Selling Fast</div>
                        <h1 style="margin: 0 0 20px 0; font-family: 'Georgia', serif; font-size: 36px; color: #ffffff; letter-spacing: 3px; text-transform: uppercase; text-shadow: 1px 1px 2px rgba(0,0,0,0.5);">ALMOST GONE</h1>
                        <p style="margin: 0; font-size: 16px; color: #ffffff; line-height: 1.7; max-width: 420px; margin-left: auto; margin-right: auto;">You have great taste, but so does everyone else. The item you're looking at is almost out of stock.</p>
                    </td>
                </tr>

                <!-- FEATURED PRODUCT -->
                <tr>
                    <td style="padding: 50px 40px; text-align: center;">
                        <a href="{{ customer.metafields.wishlist.product_url }}" style="text-decoration: none;">
                            <img src="{{ customer.metafields.wishlist.product_image }}" alt="{{ customer.metafields.wishlist.product_title }}" style="max-width: 300px; max-height: 400px; object-fit: cover; width: 100%; height: auto; margin-bottom: 25px; border-radius: 4px; display: block; margin-left: auto; margin-right: auto;">
                        </a>
                        
                        <h2 style="margin: 0 0 16px 0; font-family: 'Georgia', serif; font-size: 26px; color: #1a1a1a;">{{ customer.metafields.wishlist.product_title }}</h2>
                        
                        <!-- High Demand Alert Box -->
                        <div style="background-color: #fffaf9; border: 1px solid #fbdcdb; padding: 12px 20px; border-radius: 4px; display: inline-block; margin-bottom: 25px;">
                            <div style="color: #b02a2a; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 4px;">High Demand Alert</div>
                            <div style="color: #b02a2a; font-size: 14px; font-style: italic; font-family: 'Georgia', serif;">Only {{ customer.metafields.wishlist.inventory_quantity | default: "a few" }} left in stock!</div>
                        </div>

                        <!-- Pricing -->
                        <div style="margin-bottom: 30px;">
                            <span style="color: #1a1a1a; font-size: 24px; font-weight: bold;">\${{ customer.metafields.wishlist.new_price | default: customer.metafields.wishlist.old_price | default: "0.00" }}</span>
                        </div>
                        
                        <!-- CTA -->
                        <a href="{{ customer.metafields.wishlist.product_url }}" style="display: inline-block; padding: 16px 40px; background-color: #1a1a1a; color: #ffffff; font-size: 14px; text-transform: uppercase; letter-spacing: 2px; text-decoration: none; border-radius: 2px; font-weight: bold;">Secure Yours Now</a>
                    </td>
                </tr>

                <!-- DIVIDER -->
                <tr>
                    <td style="padding: 0 40px;">
                        <table width="100%" cellpadding="0" cellspacing="0" border="0">
                            <tr><td style="border-top: 1px solid #eeeeee; height: 1px; line-height: 1px;">&nbsp;</td></tr>
                        </table>
                    </td>
                </tr>

                <!-- FOOTER -->
                <tr>
                    <td style="background-color: #fafafa; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee;">
                        
                        <!-- Social Links -->
                        <div style="margin-bottom: 20px;">
                            {% if customer.metafields.wishlist.social_facebook != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_facebook }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/733/733547.png" alt="Facebook" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_instagram != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_instagram }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/2111/2111463.png" alt="Instagram" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_youtube != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_youtube }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/1384/1384060.png" alt="YouTube" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_twitter != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_twitter }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/5969/5969020.png" alt="X/Twitter" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_pinterest != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_pinterest }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/145/145808.png" alt="Pinterest" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                        </div>

                        <p style="margin: 0 0 15px 0; font-size: 12px; color: #888888; line-height: 1.8;">
                            You're receiving this email because you asked to be notified of price drops from <strong>{{ shop.name }}</strong>.
                        </p>
                        
                        <div style="font-size: 12px; color: #666666;">
                            {% if customer.metafields.wishlist.fnav1_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav1_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav1_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav2_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav2_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav2_l }}</a> | 
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav3_l != blank %}
                                {% if customer.metafields.wishlist.fnav3_u != '#' %}
                                <a href="{{ customer.metafields.wishlist.fnav3_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav3_l }}</a>
                                {% else %}
                                <span style="margin: 0 8px;">{{ unsubscribe_link }}</span>
                                {% endif %}
                            {% endif %}
                        </div>
                    </td>
                </tr>

            </table>
            
        </td>
    </tr>
</table>
{{ open_tracking_block }}`
  },
  price_drop: {
    id: "price_drop",
    title: "7. Notify customers when a product in their wishlist drops in price",
    description: "Use this HTML template for Wishlist Price Drop Alert Flow.",
    html: `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f9f9f9; width: 100%; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;">
    <tr>
        <td align="center" style="padding: 20px 0;">

            <table cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; box-shadow: 0 4px 15px rgba(0,0,0,0.05);">

                <!-- HEADER -->
                <tr>
                    <td style="padding: 15px 20px 0; text-align: center;">
                        <a href="{{ shop.url }}" style="text-decoration: none; color: #1a1a1a;">
                            {% if customer.metafields.wishlist.shop_logo != blank and customer.metafields.wishlist.shop_logo != "https://cdn.shopify.com/s/assets/no-image.gif" %}
                                <img src="{{ customer.metafields.wishlist.shop_logo }}" alt="{{ shop.name }}" style="max-width: 180px; height: auto; display: block; margin: 0 auto;">
                            {% else %}
                                <h2 style="margin: 0; font-family: 'Georgia', serif; font-size: 24px; text-transform: uppercase;">{{ shop.name }}</h2>
                            {% endif %}
                        </a>
                    </td>
                </tr>

                <!-- NAV LINKS -->
                <tr>
                    <td style="padding: 5px 20px 20px; text-align: center;">
                        {% if customer.metafields.wishlist.hnav1_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav1_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav1_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav2_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav2_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav2_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav3_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav3_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav3_l }}</a>
                        {% endif %}
                        {% if customer.metafields.wishlist.hnav4_l != blank %}
                        <a href="{{ shop.url }}{{ customer.metafields.wishlist.hnav4_u }}" style="display: inline-block; margin: 0 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #555555; font-weight: bold; text-decoration: none;">{{ customer.metafields.wishlist.hnav4_l }}</a>
                        {% endif %}
                    </td>
                </tr>

                <!-- HERO SECTION -->
                <tr>
                    <td style="background-color: #f4ede8; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee; border-bottom: 1px solid #eeeeee;">
                        <div style="display: inline-block; padding: 6px 16px; border: 1px solid #b02a2a; color: #b02a2a; font-size: 10px; text-transform: uppercase; letter-spacing: 3px; margin-bottom: 20px; border-radius: 30px; font-weight: bold;">Just For You</div>
                        <h1 style="margin: 0 0 20px 0; font-family: 'Georgia', serif; font-size: 32px; color: #2c1a1d; letter-spacing: 3px; text-transform: uppercase;">PRICE DROP ALERT</h1>
                        <p style="margin: 0; font-size: 16px; color: #555555; line-height: 1.7; max-width: 420px; margin-left: auto; margin-right: auto;">Great news! The piece you've been eyeing from your wishlist just went on sale. Grab it before it's gone.</p>
                    </td>
                </tr>

                <!-- FEATURED PRODUCT -->
                <tr>
                    <td style="padding: 50px 40px; text-align: center;">
                        <a href="{{ customer.metafields.wishlist.product_url }}" style="text-decoration: none;">
                            <img src="{{ customer.metafields.wishlist.product_image }}" alt="{{ customer.metafields.wishlist.product_title }}" style="max-width: 300px; max-height: 400px; object-fit: cover; width: 100%; height: auto; margin-bottom: 25px; border-radius: 4px; display: block; margin-left: auto; margin-right: auto;">
                        </a>

                        <h2 style="margin: 0 0 12px 0; font-family: 'Georgia', serif; font-size: 26px; color: #1a1a1a;">{{ customer.metafields.wishlist.product_title }}</h2>

                        <!-- Pricing -->
                        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 30px;">
                            <tr>
                                <td align="center">
                                    <span style="text-decoration: line-through; color: #999999; font-size: 18px; margin-right: 15px;">\${{ customer.metafields.wishlist.old_price }}</span>
                                    <span style="color: #b02a2a; font-size: 28px; font-weight: bold;">\${{ customer.metafields.wishlist.new_price }}</span>
                                </td>
                            </tr>
                        </table>

                        <!-- CTA -->
                        <a href="{{ customer.metafields.wishlist.product_url }}" style="display: inline-block; padding: 16px 40px; background-color: #2c1a1d; color: #ffffff; font-size: 14px; text-transform: uppercase; letter-spacing: 2px; text-decoration: none; border-radius: 2px; font-weight: bold;">Shop The Drop</a>
                    </td>
                </tr>

                <!-- DIVIDER -->
                <tr>
                    <td style="padding: 0 40px;">
                        <table width="100%" cellpadding="0" cellspacing="0" border="0">
                            <tr><td style="border-top: 1px solid #eeeeee; height: 1px; line-height: 1px;">&nbsp;</td></tr>
                        </table>
                    </td>
                </tr>

                <!-- FOOTER -->
                <tr>
                    <td style="background-color: #fafafa; padding: 50px 30px; text-align: center; border-top: 1px solid #eeeeee;">

                        <!-- Social Links -->
                        <div style="margin-bottom: 20px;">
                            {% if customer.metafields.wishlist.social_facebook != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_facebook }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/733/733547.png" alt="Facebook" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_instagram != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_instagram }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/2111/2111463.png" alt="Instagram" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_youtube != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_youtube }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/1384/1384060.png" alt="YouTube" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_twitter != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_twitter }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/5969/5969020.png" alt="X/Twitter" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                            {% if customer.metafields.wishlist.social_pinterest != "https://hidden.com" %}
                                <a href="{{ customer.metafields.wishlist.social_pinterest }}" style="display: inline-block; margin: 0 5px;"><img src="https://cdn-icons-png.flaticon.com/512/145/145808.png" alt="Pinterest" style="width: 24px; height: 24px;"></a>
                            {% endif %}
                        </div>

                        <p style="margin: 0 0 15px 0; font-size: 12px; color: #888888; line-height: 1.8;">
                            You're receiving this email because you asked to be notified of price drops from <strong>{{ shop.name }}</strong>.
                        </p>

                        <div style="font-size: 12px; color: #666666;">
                            {% if customer.metafields.wishlist.fnav1_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav1_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav1_l }}</a> |
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav2_l != blank %}
                            <a href="{{ shop.url }}{{ customer.metafields.wishlist.fnav2_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav2_l }}</a> |
                            {% endif %}
                            {% if customer.metafields.wishlist.fnav3_l != blank %}
                                {% if customer.metafields.wishlist.fnav3_u != '#' %}
                                <a href="{{ customer.metafields.wishlist.fnav3_u }}" style="color: #666666; text-decoration: underline; margin: 0 8px;">{{ customer.metafields.wishlist.fnav3_l }}</a>
                                {% else %}
                                <span style="margin: 0 8px;">{{ unsubscribe_link }}</span>
                                {% endif %}
                            {% endif %}
                        </div>
                    </td>
                </tr>

            </table>

        </td>
    </tr>
</table>
{{ open_tracking_block }}`
  }
};
