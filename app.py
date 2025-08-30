from flask import Flask, request, render_template, jsonify
import math
import json

app = Flask(__name__)

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/analyze', methods=['POST'])
def analyze():
    try:
        # 手動入力方式のみ
        surface_d_cm = float(request.form.get('surface_diameter', '0'))
        center_d_cm = float(request.form.get('center_diameter', '0'))
        back_d_cm = float(request.form.get('back_diameter', '0'))
        inner_d_cm = float(request.form.get('inner_diameter', '0'))
        height_cm = float(request.form.get('height', '0'))

        # 器壁詳細データの取得（任意入力）
        wall_max = request.form.get('wall_max', '')
        wall_min = request.form.get('wall_min', '')
        wall_center_thickness = request.form.get('wall_center_thickness', '')
        
        wall_details = {}
        if wall_max and wall_min and wall_center_thickness:
            wall_details = {
                'max': float(wall_max),
                'min': float(wall_min),
                'center': float(wall_center_thickness)
            }

        # 角度データ
        theta_outer = float(request.form.get('theta_outer', 'nan'))
        theta_inner = float(request.form.get('theta_inner', 'nan'))

        # 入力値検証
        if any(val <= 0 for val in [surface_d_cm, center_d_cm, back_d_cm, height_cm]) or inner_d_cm < 0:
            return jsonify(error='寸法が不正です'), 400

        if inner_d_cm >= min(surface_d_cm, center_d_cm, back_d_cm):
            return jsonify(error='内径は各外径より小さくしてください'), 400

        if not (math.isfinite(theta_outer) and math.isfinite(theta_inner)):
            return jsonify(error='角度が未取得です'), 400

        if not (0 <= theta_outer <= 360 and 0 <= theta_inner <= 360):
            return jsonify(error='角度は0-360度の範囲で入力してください'), 400

        # 器壁詳細の検証
        if wall_details:
            if wall_details['max'] < wall_details['min']:
                return jsonify(error='器壁最大厚は最小厚より大きくしてください'), 400
            if not (wall_details['min'] <= wall_details['center'] <= wall_details['max']):
                return jsonify(error='中心部器壁厚は最小厚と最大厚の間にしてください'), 400

        # 体積・面積計算（器壁詳細対応）
        result = calculate_complex_vessel_metrics(
            surface_d_cm, center_d_cm, back_d_cm, inner_d_cm,
            height_cm, theta_outer, theta_inner, wall_details
        )
        return jsonify(result)

    except Exception as e:
        return jsonify(error=str(e)), 500

def calculate_complex_vessel_metrics(surface_d, center_d, back_d, inner_d, height, theta_out, theta_in, wall_details=None):
    """
    複雑形状を考慮した体積・面積計算（器壁詳細対応）
    """
    R_surface = surface_d / 2.0
    R_center = center_d / 2.0
    R_back = back_d / 2.0
    r = inner_d / 2.0

    # 器壁詳細を使った高精度体積計算
    if wall_details:
        total_volume = calculate_variable_wall_volume(R_surface, R_back, r, height, wall_details)
    else:
        # 従来の台形近似による体積計算
        total_volume = calculate_standard_volume(R_surface, R_back, r, height)

    # 理想環状面積（中心径基準）
    ideal_area = math.pi * (R_center * R_center - r * r)

    # 表面積計算（外周、内周、上面、下面）
    outer_lateral_length = math.sqrt(height * height + (R_surface - R_back) ** 2)
    outer_surface_circumference = 2 * math.pi * R_center
    outer_lateral_area = outer_surface_circumference * outer_lateral_length
    inner_lateral_area = 2 * math.pi * r * height
    top_area = math.pi * (R_surface ** 2 - r ** 2)
    bottom_area = math.pi * (R_back ** 2 - r ** 2)
    total_surface_area = outer_lateral_area + inner_lateral_area + top_area + bottom_area

    # 角度ベースの残存比計算（中心径基準）
    outer_sector_area = (theta_out / 360.0) * math.pi * R_center * R_center
    inner_sector_area = (theta_in / 360.0) * math.pi * r * r
    remaining_area = max(0, outer_sector_area - inner_sector_area)

    # 残存体積（角度割合適用、外径/内径の平均で近似）
    angle_ratio_avg = ((theta_out / 360.0) + (theta_in / 360.0)) / 2
    remaining_volume = total_volume * angle_ratio_avg

    # 残存表面積計算
    angle_ratio_outer = theta_out / 360.0
    angle_ratio_inner = theta_in / 360.0
    remaining_surface_area = (
        outer_lateral_area * angle_ratio_outer +
        inner_lateral_area * angle_ratio_inner +
        top_area * angle_ratio_outer +
        bottom_area * angle_ratio_outer
    )

    # 残存率計算
    area_ratio = (remaining_area / ideal_area) if ideal_area > 0 else 0
    volume_ratio = (remaining_volume / total_volume) if total_volume > 0 else 0
    surface_ratio = (remaining_surface_area / total_surface_area) if total_surface_area > 0 else 0

    area_ratio = max(0.0, min(1.0, area_ratio))
    volume_ratio = max(0.0, min(1.0, volume_ratio))
    surface_ratio = max(0.0, min(1.0, surface_ratio))

    result = {
        'remain_area_ratio': round(area_ratio * 100.0, 1),
        'remain_volume_ratio': round(volume_ratio * 100.0, 1),
        'remain_surface_ratio': round(surface_ratio * 100.0, 1),
        'theta_outer_deg': round(theta_out, 1),
        'theta_inner_deg': round(theta_in, 1),
        'ideal_area_cm2': round(ideal_area, 1),
        'ideal_volume_cm3': round(total_volume, 1),
        'ideal_surface_cm2': round(total_surface_area, 1),
        'remaining_area_cm2': round(remaining_area, 1),
        'remaining_volume_cm3': round(remaining_volume, 1),
        'remaining_surface_cm2': round(remaining_surface_area, 1),
        'surface_diameter_cm': round(surface_d, 1),
        'center_diameter_cm': round(center_d, 1),
        'back_diameter_cm': round(back_d, 1),
        'inner_diameter_cm': round(inner_d, 1),
        'height_cm': round(height, 1)
    }

    # 器壁詳細が提供されている場合は結果に含める
    if wall_details:
        result.update({
            'wall_max_cm': round(wall_details['max'], 1),
            'wall_min_cm': round(wall_details['min'], 1),
            'wall_center_cm': round(wall_details['center'], 1)
        })

    return result

def calculate_standard_volume(R_surface, R_back, r, height):
    """従来の台形近似による体積計算"""
    segments = 100
    total_volume = 0
    for i in range(segments):
        h_ratio_1 = i / segments
        h_ratio_2 = (i + 1) / segments
        h_segment = height / segments

        # 表面→裏面方向に線形補間
        radius_outer_1 = R_surface + (R_back - R_surface) * h_ratio_1
        radius_outer_2 = R_surface + (R_back - R_surface) * h_ratio_2

        # 内径は常にr
        area1 = math.pi * (radius_outer_1 * radius_outer_1 - r * r)
        area2 = math.pi * (radius_outer_2 * radius_outer_2 - r * r)

        # 台形の断面積近似
        segment_volume = h_segment * (area1 + area2) / 2
        total_volume += segment_volume
    
    return total_volume

def calculate_variable_wall_volume(R_surface, R_back, r, height, wall_details):
    """器壁詳細を考慮した高精度体積計算"""
    segments = 200  # より細かいセグメント
    total_volume = 0
    
    for i in range(segments):
        h_ratio_1 = i / segments
        h_ratio_2 = (i + 1) / segments
        h_segment = height / segments

        # 表面→裏面方向に線形補間（外径）
        radius_outer_1 = R_surface + (R_back - R_surface) * h_ratio_1
        radius_outer_2 = R_surface + (R_back - R_surface) * h_ratio_2

        # 器壁厚さの変化を考慮（最大・最小・中心から補間）
        wall_thickness_1 = interpolate_wall_thickness(h_ratio_1, wall_details)
        wall_thickness_2 = interpolate_wall_thickness(h_ratio_2, wall_details)
        
        # 内径の変化も考慮
        inner_radius_1 = max(0, r - (wall_thickness_1 - wall_details['center']) * 0.5)
        inner_radius_2 = max(0, r - (wall_thickness_2 - wall_details['center']) * 0.5)

        area1 = math.pi * (radius_outer_1 * radius_outer_1 - inner_radius_1 * inner_radius_1)
        area2 = math.pi * (radius_outer_2 * radius_outer_2 - inner_radius_2 * inner_radius_2)

        # 台形の断面積近似
        segment_volume = h_segment * (area1 + area2) / 2
        total_volume += segment_volume
    
    return total_volume

def interpolate_wall_thickness(h_ratio, wall_details):
    """高さ位置による器壁厚さの補間"""
    # 0.0: 表面（最大厚に近い）
    # 0.5: 中央（中心厚）
    # 1.0: 裏面（最小厚に近い）
    
    if h_ratio <= 0.5:
        # 表面→中央への補間
        ratio = h_ratio * 2
        return wall_details['max'] * (1 - ratio) + wall_details['center'] * ratio
    else:
        # 中央→裏面への補間
        ratio = (h_ratio - 0.5) * 2
        return wall_details['center'] * (1 - ratio) + wall_details['min'] * ratio

if __name__ == '__main__':
    import os
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port, debug=False)